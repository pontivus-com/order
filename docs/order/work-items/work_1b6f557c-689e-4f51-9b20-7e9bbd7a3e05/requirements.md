<!-- Order template: change-r2-v2; authority: GW-DOC-WORK-LIFECYCLE-V1, GW-DOC-LIFECYCLE-CONTEXT-V2, GW-DOC-SPECIFICATION-STANDARD-V2, GW-FR-096-LIFECYCLE-AUTHORITY-DISPOSITION -->

# 0.6.0 functional design addendum — minimum concurrent execution delta

**Status:** revised preparatory functional design, not admitted R2. Supersedes the over-scoped draft at prior Git history. The Work request and accepted post-UAT R1 remain prerequisites. This document defines only the required behavioral delta; existing canonical requirements remain binding by reference.

## P2 intent and R1 factual basis

Execute approved plans faster and with less model context overhead. Multiple approved WorkItems and multiple independently executable tasks within each WorkItem must progress concurrently, using the existing task, Run, approval, workspace and verification model. See research E01–E29. Remove contradictory serial-only P2/P3 restrictions at the existing owners; do not reconstruct product architecture.

## Functional authority disposition ledger

| Requirement | Disposition | Canonical owner |
|---|---|---|
| F01 | DELTA | GW-DOC-WORK-LIFECYCLE |
| F02 | DELTA | GW-DOC-SPECIFICATION-STANDARD |
| F03 | DELTA | GW-DOC-LIFECYCLE-CONTEXT |
| F04 | DELTA | GW-DOC-WORKBENCH-UX |

## Required observable outcome/delta

**F01 — Concurrent execution.** The existing coordinator can progress multiple approved WorkItems and multiple eligible independent tasks in each, simultaneously, under a bounded capacity. Reuse existing dependency eligibility, independent task/Run identities, isolated checkouts, role continuation, validation, retry budgets and exact Approval/candidate-set semantics. Remove unrelated global execution exclusion. Capacity is refilled promptly when eligible work exists, with available slots permitting both levels of concurrency rather than monopolization by one plan. A task-local failure, cancel or retry cannot interrupt unrelated approved work; a genuine approval-wide authority or scope return remains approval-wide. Independent ready siblings may progress despite a task-local blocker; derive aggregate blocked/active meaning consistently from current Approval task facts. Preserve the existing stage order and transition owner, exact upstream returns, per-task causal Run/validation chain and single current Acceptance per WorkItem. No old Approval may progress after an upstream return or into a new sign-off. No new task state or broad lifecycle change is required by this intent.

**F02 — Parallel-efficient planning.** PLAN decomposes approved work into the minimum sufficient cohesive tasks, maximizing safe independent execution while avoiding needless fragmentation, redundant context and unjustified sequential dependencies. Each task remains independently executable and verifiable from the immutable Approval baseline; tightly coupled cumulative changes remain ordered internal steps of one task. Use existing dependsOn, scope/exclusions, authorityRefs, acceptanceRefs, concernIds, changeSurface and gates. R3 rejects unsafe independence, conflicting effects, unneeded serial edges, unsupported execution assumptions and excessive duplication. Do not invent dependency kinds or a new graph contract.

**F03 — Context efficiency.** Preserve full signed Approval integrity, freshness and complete protected-path policy. Use existing signed task references, applicable governing material and exact role/failure/candidate context to avoid injecting unrelated material into each implementation session. Reuse existing authority resolution, source-aware custody and rendering; missing required material fails closed. No new context store, summary authority, generic range schema or change to unrelated pre-signoff prompts is required.

**F04 — Concurrent operation in existing Workbench.** Existing queue and Implementation master/detail must accurately show multiple active plans/tasks, task progress and blockers and permit exact eligible task start, active Run cancellation and blocked-task recovery. Preserve current/historical distinction, task selection, navigation and existing Acceptance behavior; adapt only consumers demonstrably affected by singular assumptions. No new dashboard, header redesign, dependency editor, metrics UI or independent control plane.

## Acceptance criteria

| Requirement | Minimum proof |
|---|---|
| F01 | Actual simultaneous execution of at least two independent tasks in one approved WorkItem and a task in another, with bounded capacity; independent work in the same configured repository and across configured repositories; dependency and admission refusal, capacity refill, task-local failure/cancel, restart, stale approval and exactly-once terminal/aggregate transitions. All existing verification and Acceptance law still holds. Cover the D03 transition matrix: sign-off, ordinary and QA execution, continuation gaps, mixed blocked/active, exact Resume, all-no-op, last-task race, stale return/new approval, source mutation and shutdown/restart. |
| F02 | Representative plan uses existing task contract, genuine parallel opportunities, no unnecessary serial edges, no unsafe overlap, dependency on another task's candidate bytes or joint correctness claim that separate candidate verification cannot establish; R3 rejects invalid decomposition. |
| F03 | Actual model request for Builder/Reviewer/Remediator omits irrelevant signed material while retaining required authority, scope protections, role evidence and exact closure integrity. Compare aggregate input tokens/context on matched workload; no loss of correctness. |
| F04 | Existing queue and master/detail show concurrent activity and exact task/Run controls, including blocked/active siblings, stale/historical selection, navigation and responsive/keyboard/theme regression. No false candidate acceptance or unrelated action target. |

Measure matched representative serial vs concurrent execution elapsed time and actual token expenditure where provider usage is available; otherwise distinguish measured prompt size from token/billing estimates. Prove positive overlap, less avoidable context and improved elapsed time without weakening verification. Use the matched-workload protocol in DESIGN D02.2: positive actual overlap, strictly less avoidable injected input on the materiality case and lower end-to-end elapsed time on the overlap case, with unchanged required correctness. Real token expenditure is measured only from available provider usage, not inferred from fixture payload length. No telemetry product or arbitrary percentage target. Confirm representative workload and feasibility after UAT.

## Scope/exclusions

Only required changes to existing planning/context, scheduler/admission, exact task/Run effect and lifecycle semantics, and affected presentation/transport/verification. Retain original signed plan schema, eligibility-only dependencies, immutable baseline, task-owned candidates, existing candidate-set Acceptance, single daemon/SQLite owner, current roles, source-aware authority and verification. No mandatory material dependency transport, integrated candidate composition engine, graph editor, new priority/fairness policy, quotas, resource reservation subsystem, capacity UI, persisted scheduling state, migration or schema version unless an exact required fact cannot be represented and owner approves the minimum extension. A simple bounded execution limit using the existing configuration mechanism or deterministic default is sufficient; no new setting assumed. No unrelated lifecycle redesign, provider change or automatic delivery.

## Failure/negative behavior

Maintain existing dependency, exact task scope, freshness, validation and failure classification. Never double-admit a task, cancel another task, accept a partial/stale candidate set or propagate another task's bytes. If safe independent execution cannot be established, keep coupled work together or return to PLAN. For genuinely approval-wide return, stop/fence affected work; task-local blockers are not a reason to globally serialize. Any proposed new feature requires evidence of necessity and explicit scope decision.

## Material compatibility/security/performance constraints

REFERENCE existing GW-DOC-WORK-ITEM-DOCUMENT-SYSTEM, GW-DOC-CANONICAL-CONTRACTS, GW-DOC-PROJECT-GOVERNANCE-INTEGRATION, GW-DOC-VALIDATION-STANDARD, GW-DOC-OPENCODE-INTEGRATION, GW-DOC-MINIMUM-CHANGE and repository delivery. Existing semantic pins and historical evidence remain unchanged. Do not duplicate them as new functional requirements. Existing proof must be retained; add targeted concurrent-path evidence only.

## Open product/authority questions

Post-UAT exact baseline and authority resolution; actual pinned provider and gate isolation; confirmation of the proposed fixed bounded capacity and existing aggregate/Resume semantics, practical matched workload and actual evidence. No new configurable capacity or public policy surface is required. No production expansion absent proven necessity. R2 admission requires actual post-UAT research and current owner reconciliation.
