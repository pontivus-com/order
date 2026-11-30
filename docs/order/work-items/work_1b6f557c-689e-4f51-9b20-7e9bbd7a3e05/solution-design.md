<!-- Order template: change-design-v2; authority: GW-DOC-LIFECYCLE-CONTEXT-V2, GW-DOC-TECHNICAL-ARCHITECTURE-V2 -->

# Minimum-delta solution design — preparatory direction

**Status:** deliberately narrowed design direction, not admitted DESIGN or executable specification. Finalize only after accepted post-UAT R1 and functional design. Research E01–E12 is the reuse-first factual basis. No new model presumed.

## Requirement-to-solution map

| Design obligation | Requirement | Minimum extension |
|---|---|---|
| D01 | F01,F02 | Existing task dependency/approval semantics and bounded concurrent dispatch |
| D02 | F03 | Existing authority projection narrowed to task/role |
| D03 | F01 | Existing lifecycle, validation, recovery and candidate-set integrity under overlap |
| D04 | F04 | Existing Workbench, exact commands and projections |

## Canonical owner/affected boundaries

Amend only actual contradictory propositions in GW-DOC-SYSTEM-BRIEF, GW-DOC-WORK-LIFECYCLE, GW-DOC-EXECUTION-CONTROL-PLANE, GW-DOC-TECHNICAL-ARCHITECTURE, GW-DOC-SPECIFICATION-STANDARD, GW-DOC-LIFECYCLE-CONTEXT, GW-DOC-WORKBENCH-UX and GW-DOC-WORKBENCH-COMPONENT-ARCHITECTURE. Inspect GW-DOC-CANONICAL-CONTRACTS for singular admission/continuation law and change only affected semantic clauses; retain data/schema shapes unless necessity proven. Resolve version pins by existing canonical law; no blanket version bump or migration.

## Existing capability/reuse, behavior to replace, and necessary new concepts

Reuse ExecutionTask, SignedTaskBlock, dependsOn, executionTaskIsEligible, aggregateTaskCompletion, independent Run/Event identity, existing activeProviders map and exact task continuation, SQLite plural task query, Git fresh checkout/replay, pinned provider session, V0–V7, candidate member set/Acceptance and existing Workbench master/detail. Replace singular running-task lookup, global count==0 checks, tickActive held for task lifetime, unnecessarily full prompt projection and single-task observation/command assumptions. No new canonical fact has yet been proven necessary.

## Technical requirements/architecture

### D01 — Existing coordinator, plural task progression

Retain existing queue ordering and dependency eligibility; select eligible tasks until bounded capacity occupied. Admission rechecks exact task state, current approval, dependencies, relevant readiness and capacity in existing serialized transaction; one Run/continuation per task. Replace global singleton lookup with exact-task lookup/iteration over existing running links. Existing driveExecutionTask loop becomes scoped to its task, with transient supervision preventing duplicate drive, not new durable job state. Scheduling exclusion protects only admission/refill decisions; never held across full agent duration. Wake on available capacity and eligible work, reuse existing startup/periodic/manual entry points. Exact manual task command and queued Acceptance correction share existing admission rules; keep current QA correction semantics. Verify all shared provider/gate/resources, preserve necessary exclusive effect guards but not unrelated global task exclusion. Use current schema and deterministic limit unless concrete evidence requires minimum extension. No priority classes, per-project quotas or distributed machinery.

Existing dependsOn remains eligibility-only. PLAN/R3 establish baseline-independent tasks with compatible effects; cumulative changes stay inside one task. Retain immutable Approval baseline and separate candidates; no material dependency types, ancestor patch replay or automatic cross-approval merging. Verify scope/semantic independence and existing candidate-set correctness; if a demonstrated required case is not safely represented, return to functional/design owner for narrowly justified decision, not a general composition engine.

### D02 — Existing context resolver and renderer

At approvalContext/approvalContextForRun retain exact signed closure integrity and all protected paths, but select task-applicable material via existing authorityRefs/acceptanceRefs/concerns, mandatory P1 and applicable P3/P4/P6, signed source identity/ranges and exact role/candidate/failure evidence. Reuse existing source-aware projection and renderArtifacts. Do not pass irrelevant sibling authority solely because signed. Hash actual selected context using existing context identity law; inspect all reconstitution and historical checks before changing it. No new store, carrier, generic range protocol or unrelated stage prompt changes.

### D03 — Existing per-task proof and aggregate lifecycle

Retain each Run role, existing workspace/replay, candidate capture, V0–V7, task terminal states, bounded recovery and candidate member evidence. Audit every former global assumption in admission, continuation, finalize, task-local block/cancel, startup recovery and aggregate transitions. Exact current approval/Run/task rechecks must reject late results after cancel/upstream return; protect other approvals. Derive correct active/blocked WorkItem semantics with independent siblings, and permit exact recovery; use existing event/state vocabulary where sufficient. Keep all-task completion predicate and atomic exact candidate membership/Acceptance admission; verify duplicate simultaneous completions and no partial set acceptance. Existing per-member QA correction and retest remain; no new aggregate candidate or validation subsystem. Reuse existing proof, extend tests for actual concurrent races, not duplicate ordinary serial cases.

### D04 — Existing Workbench and command boundary

Adapt existing task master/detail, current-owner/validation projections and exact task/Run mutation targets. Use existing task list and executionTaskRuns; show all active tasks and accessible blockers, exact selected detail and historical read-only state. Queue conveys concurrent WorkItem activity using minimum necessary existing row/status projection. Keep navigation/header, PLAN Markdown, Approval and Acceptance composition; no new global activity panel, dashboard, graph, settings screen or metrics view. Correct Context/Evidence/rail/currentness only where singular consumers break. Reuse exact start and cancel routes; investigate existing resumeWorkItem semantics, extend the owning command only if exact blocked-task identity cannot be safely expressed. Reuse existing HTTP and canonical ingress, no new DTOs. Test changed interaction states in pinned component grammar, responsive/theme/keyboard and stale selection.

## Contracts/state/data-flow changes

Current signed PLAN -> existing materialized tasks -> existing eligibility -> bounded atomic admission -> independent existing task Run/role loop -> existing task proof -> existing aggregate candidate-set Acceptance. Preserve immutable approval/candidate histories. No migration, dependency schema, state/event or public command addition asserted. If an exact required missing fact or command is demonstrated, document why reuse fails and resolve minimal canonical change before PLAN.

### Integration impact inventory (investigate, not mandatory mutation)

| ID | Boundary and existing owner | Preliminary disposition / required evidence |
|---|---|---|
| I01 | P2/P3/PLAN/R3/templates | EXTEND only serial clauses and parallel decomposition/readiness law; existing task grammar reused. |
| I02 | Approval/task reconstruction, core/contracts, SQLite | REUSE; prove plural materialization and exact scope/currentness. |
| I03 | coordinator/execution/runtime, scheduler/automatic/manual/QA ingress | EXTEND singleton removal, bounded dispatch and exact continuation. |
| I04 | OpenCode, Run/provider map and permission | REUSE mechanism; EXTEND only actual cross-session isolation defect, if demonstrated. |
| I05 | Git workspace, capture/replay | REUSE; verify isolated same/different repo effects. No composition expansion. |
| I06 | validation/checkpoint/gate environment | REUSE V0–V7; extend only concurrent effect isolation and exact evidence admission. |
| I07 | lifecycle/cancel/resume/restart/Acceptance | EXTEND singular aggregate/current-owner assumptions; preserve candidate-set/QA semantics. |
| I08 | SQLite/storage/upgrade | REUSE; inspect uniqueness constraints and historical semantics; no assumed migration. |
| I09 | Settings/config/readiness | CHECK existing capacity/default and actual resource guards; extend only if essential. |
| I10 | HTTP/CLI | EXTEND affected tick/command/observation semantics only; reuse exact routes. |
| I11 | PLAN/readiness/approval UI | REUSE unless existing signed task inspection insufficient. |
| I12 | Queue/app shell | EXTEND existing row/status only if needed; no header change. |
| I13 | Implementation UI/core projections | EXTEND exact task detail, active/blocker visibility and commands. |
| I14 | Acceptance/Context/Evidence/Complete | REUSE; correct actual singular consumers only. |
| I15 | Existing components/theme/reference atlas | REUSE; update impacted derived captures and assertions only. |
| I16 | Existing required productive certification | EXTEND targeted concurrency and context/performance scenarios; no new harness architecture. |
| I17 | Canonical refs/catalog/installation/delivery | CHECK exact changed semantics, update only affected pins/material; preserve existing delivery. |

Post-UAT investigation must prove each disposition against actual producer/carrier/consumer and effects, including negative paths. CHECK is unresolved, not authorization; settle as REUSE/EXTEND/NOT IMPACTED. Any extension must trace to F01–F04 or existing binding invariant and show why no-change/reuse is insufficient.

## Decisions/rationale/rejected alternatives

Reject second scheduler, dependency composition/propagation, new task model, generic resource engine, new state/persistence/telemetry subsystem and expanded UI as unsupported by minimum scope. Keep existing architecture. Exact bounded capacity, runtime provider/gate feasibility, affected lifecycle/command semantics and context selection must be resolved against actual successor; do not invent a technical design beyond that.

## Compatibility/preservation

Preserve existing task/schema semantics, retained approval and evidence, permission/scope, candidate-set review, UAT correction and all unrelated canonical functionality. No code change purely for cleanup or speculative future support.

## Failure behavior

Exact task-local effects must not affect other tasks, except actual approval-wide authority failure. Existing classification, budgets and governing return retained; no new failure taxonomy. Reject missing/unsafe scope, currentness and proof; stop on unresolvable semantic conflict.

## Validation obligations

Targeted actual overlap at both dimensions, dependency/capacity/duplicate checks, isolated workspaces/provider/gate effects, scoped failure/cancel/restart, aggregate/Acceptance races, minimal context/full closure integrity and existing Workbench exact action identity; matched serial/concurrent workload and prompt economy. Reuse post-UAT mandatory verification; no new certification framework. Final DESIGN must prove actual affected edges before signed PLAN.
