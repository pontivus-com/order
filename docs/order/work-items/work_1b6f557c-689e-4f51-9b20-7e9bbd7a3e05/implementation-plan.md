<!-- Order template: change-plan-v2; authority: GW-DOC-LIFECYCLE-CONTEXT-V2, GW-DOC-CANONICAL-CONTRACTS-V2, GW-DOC-SPECIFICATION-STANDARD-V2 -->

# Minimum-delta implementation planning direction

**Status:** conditional planning draft only, not signed P7. Earlier broad A01–A12 proposal superseded. Do not implement until accepted post-UAT research, admitted functional design, precise solution design and independent R3. Work packages below identify minimal responsibilities, not a second task model or required file-change list.

## Exact task units/dependencies/objectives

| Package | Dependency | Requirement/design | Objective / minimum forecast |
|---|---|---|---|
| A01 | accepted successor and admitted design | F01,F02 / D01 | Reconcile affected canonical serial restrictions, planning/readiness and actual signed execution scope. Retain task contract; no material dependency schema. |
| A02 | A01 | F01 / D01,D03 | Adapt existing coordinator, exact task admission/continuation, capacity, recovery and affected aggregate transitions. Use existing per-task state, workspaces, provider and validation; remove global exclusion. Close E13–E17/E22–E27 admission/refill, Settings/account lifetime guards, exact task recovery, stale effects, provider startup and shutdown/gate isolation. |
| A03 | A01 | F03 / D02 | Narrow existing task/role context material projection; retain full integrity and protected paths. Independently executable from A02 only if actual shared authority/execution owner conflicts resolved. |
| A04 | A02 | F04 / D04 | Correct affected existing UI projection/commands and queue/master-detail states, including E19/E28 exact execution Resume and active-plus-blocked coherence. Reuse current surfaces. |
| A05 | A02–A04 | F01–F04 / D01–D04 | Run required existing gates and targeted concurrent, context and UX proof; matched performance evaluation; independent QA and exact final acceptance. Author proof at owning package, not separate new test architecture. |

This is a responsibility forecast, not a mandate to create five signed tasks. Combine coupled work where baseline independence cannot be proved; split only when existing contract permits meaningful independent execution. Optimize the plan itself without assuming unimplemented concurrency. No native self-bootstrap.

## Requirement/design traceability

F01 → A01/A02/A05; F02 → A01/A05; F03 → A03/A05; F04 → A04/A05. DESIGN I01–I17 is investigation inventory, not mandatory source modification. R3 checks actual complete affected consumers and proof, including explicit unchanged dispositions.

## Module ownership/decomposition constraints and architecture-feedback checkpoints

Reuse existing canonical owners, FCIS, SoC, DRY and strict typing. No DTOs, second orchestration/state model, new dependencies, generic adapters or speculative refactors. Preserve exact Approval, task, Run, candidate and verification meanings. At each actual architecture-affecting step execute existing required fitness checks under admitted cadence; do not weaken scope or tests. Any proposed new schema, persistence, config, event, API or module requires exact necessity and design resolution before implementation.

## Expected production and test/validation surface

| Package | Forecast existing owners (confirm post-UAT) | Completion evidence |
|---|---|---|
| A01 | Existing P2/P3/P4/P6 docs, current refs and actual PLAN/R3 authoring consumers | Contradictory serial law removed; existing dependency/contract retained, exact owner and version trace. |
| A02 | daemon/coordinator.ts, execution.ts, runtime.ts; core/lifecycle.ts; existing Run/SQLite/server/settings consumers only where proven | Actual bounded overlap and refill, exact admission/continuation, no duplicate claims, isolated same/different repo effects, task-local failure/restart and aggregate/QA correctness. Guard Settings/account/source mutations between roles, exact ready-root/manual admission, cancel during delayed startup and gates, shutdown drain and no recovery of live Runs. Close every D03.1 transition row, including repeated local block, final runnable sibling then blocked aggregate, multiple exact Resume, all-no-op/mixed terminal, concurrent last-task finalizers, old Approval return/re-signoff and queued QA alongside unrelated execution. |
| A03 | daemon/authority.ts and execution prompt/render consumer; existing core selector if applicable | Actual role requests exclude irrelevant material; relevant PLAN/authority evidence retained, full integrity/permissions and historical context reconstitution intact (E18). |
| A04 | core/lifecycle.ts, ui/ExecutionWorkspace.tsx, WorkItemWorkspace.tsx, WorkItemQueue.tsx and affected exact HTTP/observation consumers | Concurrent active/blocked tasks visible without false convergence; exact start/cancel/resume for multiple blockers/active siblings, stale/historical/focus and existing layout regression. No new UI surface. |
| A05 | Existing core/daemon/provider/browser/installed certification and manifest verification owners | Required gates and targeted proof, equivalent workload timing/context/token results, actual installed evidence and final independent QA. Real pinned simultaneous processes with separate Drive correlation (E20), shared DB/session/permission isolation and exact cancellation; reuse existing test harness. |

## Required deletions/replacements

Remove only singular lookup, global RUNNING exclusion, long-lived tick exclusion, overbroad context selection and singular UI/recovery assumptions proven to conflict with requirements. No dependency composition, generic scheduler policy, persistence redesign or broad interface replacement. Retain historical provenance and valid existing tests.

## Completion evidence

Actual post-UAT baseline, admitted exact functional/design delta, complete reuse/impact inventory, exact signed scope, required tests and architecture fitness, independent review and final integrated release verification. No task may be completed on documentation-only or simulated success.

## Minimum-change forecast

Start from no new schema, migration, dependencies, state, settings, UI surfaces or provider. A new or changed semantic fact is allowed only if source/effect evidence proves existing capability insufficient for F01–F04 and DESIGN admits the narrow correction. Do not turn the integration inventory into implementation scope. Measure representative work without adding a telemetry product.

## Verification contract

Use current authoritative gates and existing post-UAT installed certification. Treat D03.1 as the required transition coverage inventory: map existing tests and add only missing positive/negative/race propositions at owning core, daemon, browser and productive proof boundaries. Preserve pre-signoff single-owner, source/authority reconciliation, acceptance round and historical behavior; update obsolete singleton assertions only. E29 identifies existing proof to reuse. R3 rejects any unowned transition producer, missing observer or unresolved lifecycle state combination. Add only missing concurrent behavior proofs: real overlapping sessions across both dimensions, existing dependency and scope admission, capacity refill, task-local failure/cancel/recovery and approval-wide stale fence, concurrent finalization/Acceptance, minimal context/full protection and exact UI observation/actions. Measure matched serial/parallel elapsed time and token usage where observable; keep proof of correctness identical. No fixture success or bypass. Check actual changed producer/carrier/consumer paths and retain unaffected proof.

## Canonical order-tasks block

Intentionally absent until exact accepted baseline and admitted DESIGN; do not fabricate signed tasks. R3 must prove S7–S11, all material decisions and narrow scope, then bind exactly one canonical signed block under current semantics or explicitly authorized external implementation mechanism. No readiness verdict claimed.
