<!-- Order template: change-r2-v2; authority: GW-DOC-WORK-LIFECYCLE-V1, GW-DOC-LIFECYCLE-CONTEXT-V2, GW-DOC-SPECIFICATION-STANDARD-V2, GW-FR-096-LIFECYCLE-AUTHORITY-DISPOSITION -->

# 0.6.0 functional design addendum — parallel implementation

**Status:** substantive preparatory R2 draft; not admitted. Revalidate against accepted post-UAT R1 before functional authority adoption. Requirement IDs and dispositions are proposed local trace keys, not new permanent canonical IDs. Work request owns P2 intent; amend current P2/P3 owners through normal stage decisions; no implementation authority.

## P2 intent and R1 factual basis

See [Work request](work-request.md) and [preparatory research](research.md). Required product change: remove implementation throughput bottleneck through both levels of concurrency, optimized plan/context, safe verified composition and complete operator UX. P2 owner GW-DOC-SYSTEM-BRIEF must explicitly replace contradictory multi-repository non-goal and serial-only implications; no distributed worker or automated delivery scope.

## Functional authority disposition ledger

| Requirement | Disposition | Canonical owner |
|---|---|---|
| F01 | DELTA | GW-DOC-WORK-LIFECYCLE |
| F02 | DELTA | GW-DOC-WORK-LIFECYCLE |
| F03 | DELTA | GW-DOC-SPECIFICATION-STANDARD |
| F04 | DELTA | GW-DOC-SPECIFICATION-STANDARD |
| F05 | DELTA | GW-DOC-LIFECYCLE-CONTEXT |
| F06 | DELTA | GW-DOC-WORK-LIFECYCLE |
| F07 | DELTA | GW-DOC-WORK-LIFECYCLE |
| F08 | DELTA | GW-DOC-WORK-LIFECYCLE |
| F09 | DELTA | GW-DOC-VALIDATION-STANDARD |
| F10 | DELTA | GW-DOC-VALIDATION-STANDARD |
| F11 | DELTA | GW-DOC-WORK-LIFECYCLE |
| F12 | DELTA | GW-DOC-WORK-LIFECYCLE |
| F13 | DELTA | GW-DOC-WORKBENCH-UX |
| F14 | DELTA | GW-DOC-WORKBENCH-UX |
| F15 | DELTA | GW-DOC-WORKBENCH-UX |
| F16 | DELTA | GW-DOC-WORKBENCH-UX |
| F17 | DELTA | GW-DOC-WORKBENCH-UX |
| F18 | DELTA | GW-DOC-INSTALLATION-READINESS |
| F19 | DELTA | GW-DOC-VALIDATION-STANDARD |
| F20 | REFERENCE | GW-DOC-WORK-ITEM-DOCUMENT-SYSTEM |
| F21 | REFERENCE | GW-DOC-PROJECT-GOVERNANCE-INTEGRATION |
| F22 | REFERENCE | GW-DOC-VALIDATION-STANDARD |
| F23 | REFERENCE | GW-DOC-WORK-LIFECYCLE |

## Required observable outcome/delta

| ID | Required behavior |
|---|---|
| F01 | Multiple approved plans can progress concurrently across projects and safely within one repository; no unrelated global execution lock. |
| F02 | Multiple independent ready tasks of the same approval can progress concurrently, simultaneously with F01. |
| F03 | PLAN minimizes cohesive task count, avoidable sequential dependencies, redundant context and duplicated validation while preserving semantic ownership; distinguishes ordering vs material prerequisites and identifies conflicts/resources. |
| F04 | R3 independently evaluates dependency completeness, parallel opportunity, semantic conflict, context sufficiency, actual implementation feasibility, verification and measurable economy. |
| F05 | Full signed authority and freshness closure remains independently checked; each stage/task/role receives exactly necessary applicable source identities/ranges, task definition, inputs and evidence. |
| F06 | Automatic scheduling admits eligible work promptly according to bounded capacity, priority and non-starvation, preserving task identity and dependencies. |
| F07 | Tasks sharing incompatible semantic mutation or exclusive resource boundaries cannot run in unsafe overlap; isolated independent candidates can run safely. |
| F08 | Material prerequisites consume exact verified current dependency outputs, while pure ordering dependencies transfer no bytes. |
| F09 | A WorkItem with changes reaches Acceptance only after deterministic composition and integrated verification of its exact successful member set; all-no-op remains governed. |
| F10 | Task and aggregate proof have separate exact evidence applicability; reuse unaffected valid evidence and rerun all impacted checks. |
| F11 | Independent failures, retries, remediation and cancellation affect only exact task/Run and dependent closure unless governing scope requires WorkItem/approval-wide return. |
| F12 | Recover independently after restart, crash, provider loss and partial candidate or verification effects; reject stale or superseded lineage and protect immutable approvals. |
| F13 | Queue and application-level activity reveal concurrent plans across projects, compact aggregate progress, waiting and actionable blockers without changing project selection or creating a second workflow dashboard. |
| F14 | PLAN/readiness/approval inspection exposes task objectives, dependency/ownership boundaries, expected concurrency and evidence/efficiency obligations using derived canonical plan facts. |
| F15 | Implementation retains stable master/detail and exposes every active/ready/waiting/blocked/terminal task, its exact Run role, validation, dependency and current evidence; selected history is observational. |
| F16 | Exact eligible task start, active Run cancellation, blocked task recovery and WorkItem-wide actions are distinguishable, explicitly targeted, consented where destructive, fail closed on stale identity. |
| F17 | Acceptance, Context, Evidence and Complete show exact composed candidate, member lineage, task/integrated proof, affected finding/retest scope and historical versions. |
| F18 | Supported execution capacity and provider/resource constraints are observable and configurable at appropriate existing Settings owner; readiness is operation-specific. |
| F19 | Demonstrate speed and token economy using equivalent representative workloads with baseline, method, correctness and pre-agreed thresholds. |
| F20 | Retain resolvable historical schema/authoring/Approval semantics and protected evidence; version changed meaning at owning contracts. |
| F21 | Preserve exact Order/project origin, project-specific authority/permissions and verified independent source custody. |
| F22 | Maintain required deterministic gates, independent semantic/architecture/minimum-change proof and exact installed productive-path certification. |
| F23 | No implicit publication; original sign-off and human Acceptance boundaries remain independent and exact. |

## Acceptance criteria

| ID | Observable positive and negative evidence |
|---|---|
| F01 | Two independent approvals execute overlapping agent intervals; unrelated cancellation or failure cannot stop the other. |
| F02 | At least two tasks under one approval and a task under another execute simultaneously; one active productive turn per Run remains. |
| F03 | Graph covers all requirements, no cycles or unjustified edges; every task independently admissible when inputs ready. No per-file fragmentation, hidden shared mutation or unsupported baseline assumptions. |
| F04 | Reject unnecessary serialization or fragmentation, missing material dependency, unowned conflict, undefined acceptance threshold or runtime unavailable prerequisite; no fake sign-off. |
| F05 | Observed model requests exclude irrelevant authority and sibling material, include every mandatory reference, current dependency lineage and necessary role evidence; missing/ambiguous/tampered source blocks before invocation. |
| F06 | Capacity saturation queues rather than fails eligible work; release of capacity wakes scheduler; exact manual admission shares same rules; duplicate/stale starts cannot double-claim. |
| F07 | Conflicting semantic/physical scope or resource claim is refused/deferred deterministically; no unauthorized scope expansion, implicit merging or shared mutable workspace. |
| F08 | Downstream execution input identity and constituent lineage match its approval; changing upstream output invalidates affected descendants; unauthorized, stale, conflicting or missing input blocks. |
| F09 | Individually passing incompatible candidates cannot pass as a whole; final integrated tree and gate evidence are exact; no cross-approval auto-merge or delivery. |
| F10 | Task patch evaluated against its authorized input, no charge for dependency bytes; required integrated gates run against composed tree; invalid proof cannot be reused by hash alone or across semantic changes. |
| F11 | One blocked task leaves independent siblings and other approvals progressing; retry budgets cannot reset by restart or task switch; cancellation cannot cancel unrelated session; material change routes upstream. |
| F12 | Interrupted claims reconcile exactly once; terminal results not rewritten; stale approval stops affected work and cannot publish late result; unaffected work continues. |
| F13 | Project switch and history preserve active work; current counts derive from canonical facts, errors/stale data honest; keyboard/responsive/theme proof. |
| F14 | Operator can inspect all signed tasks and constraints, see rejected readiness reason and exact currentness; historical inspection cannot authorize current task; no editable shadow DAG. |
| F15 | Multiple active roles visible and selectable; current blockers reachable without stealing selection/focus; one task's refresh/error does not overwrite another; no fake progress. |
| F16 | Concurrent/stale browser commands cannot affect another task/approval; selected historical Run remains read-only; task vs WorkItem scope and consequences visible. |
| F17 | Final acceptance blocked during incomplete, stale, conflicting or failed composition; changed member triggers exact impacted retests; unaffected evidence preserved; acceptance remains explicit. |
| F18 | Invalid capacity rejected, changes do not kill or retarget active work, provider/account failure only blocks dependent admissions; no global false-ready state. |
| F19 | Observe real overlap, elapsed time/critical path, total tokens incl. roles/retries/tool context, gate overhead and recovery; distinguish deterministic simulated proof from measured live model cost; do not trade correctness for metric. |
| F20 | Legacy approved work remains readable and executes under admitted legacy semantics or explicit governed return; no silent rebinding, migration loss, fabricated currentness or scope widening. |
| F21 | Cross-project and same-path dual-origin negatives; project changes cannot expose unrelated authority or provider tool scope. |
| F22 | Real pinned integration, actual native tool effects, migration, negative/concurrent race and rendered evidence, no skipped mandatory cases or green synthetic success. |
| F23 | No automatic commit to operator branches, push, merge, release or deploy; stale final identity rejected; historical accepted evidence stays immutable. |

## Scope/exclusions

Scope is planning/readiness/approval, task and plan execution, exact authority context, candidate input/composition, scheduling/capacity, validation/recovery, affected persisted/runtime/transport/UX and installation/certification boundaries. Keep existing UAT scope independent. No general workflow editor, distributed workers, multi-coordinator, supervisory agent, automatic cross-WorkItem merge, auto-publish, duplicate task model, redundant state/DTOs, unrelated authoring redesign, or protection relaxation. Pre-existing serial plans remain governed historical inputs, not design authority.

## Failure/negative behavior

Failures are classified at their actual owning boundary, with task-local recovery when authorized and approval-wide return only for actual material impact. Waiting due to dependency/conflict/capacity is not a new canonical terminal state. No task can start on missing, stale or unapproved inputs; no model can bypass admission by creating tasks; no late completion can overwrite cancelled or superseded state. A task that passes does not imply aggregate success. Cross-WorkItem interference, silent dependency rebinding, illegal merge conflict resolution, unsafe recovery and misleading UI are hard failures. See individual criteria for positive/negative pairing.

## Material compatibility/security/performance constraints

Use exact prior approved baseline and retained contract semantics; preserve protection, strict typed ingress, authoritative source identity, permissions, user-approved scope, existing FCIS/SoC/DRY and minimum change. Resource admission is bounded; no external network, credential or filesystem expansion. The performance comparison uses same workload/requirements, model/provider settings, available resources and verification obligations; report repeated runs with dispersion and context/token categories, wall time, critical path, queue wait, gate cost, retries and correctness. Proposed acceptance policy: prove positive overlap for both dimensions and faster wall time than matched serial mode on representative parallelizable work, lower aggregate input tokens than the prior full-closure approach for materiality-rich workloads, and no loss of required correctness. Establish exact numerical thresholds, workload identities, sample counts and statistical treatment in R2/DESIGN before PLAN admission based on post-UAT measurements; no unsupported numeric target is binding now.

## Open product/authority questions

Blocking: approved successor, baseline metrics and numerical targets; exact capacity controls/defaults and fairness policy; exact meaning of task-local cancel/recovery vs WorkItem-wide return; handling unresolved same-repository semantic conflicts; exact user interaction/UX decisions; historical in-flight upgrade policy. Resolve in owning stages, not implementation. See DESIGN candidate decisions and PLAN entry gates. No R2 promotion until all material P2/P3 decisions are resolved and adopted at their owners.
