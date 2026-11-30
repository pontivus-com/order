<!-- Order template: change-plan-v2; authority: GW-DOC-LIFECYCLE-CONTEXT-V2, GW-DOC-CANONICAL-CONTRACTS-V2, GW-DOC-SPECIFICATION-STANDARD-V2 -->

# 0.6.0 parallel implementation addendum — implementation specification

**Status:** substantive preparatory PLAN draft; no executable authorization. Work request prerequisite is mandatory. Do not run these work packages until exact post-UAT R1, R2, DESIGN and independent R3 are admitted. A01–A12 below are dependency/work-package identifiers for planning, not a second canonical signed task representation or an admitted order-tasks block.

## Exact task units/dependencies/objectives

| Work package | Depends on | Requirement/design/integration trace | Objective and required changes |
|---|---|---|---|
| A01 | — | F01–F23 / D01,D08 / I01,I17 | Reconcile admitted P2/P3 delta and P4–P6 owner decisions, versioned refs and exact graph/schema templates. Bind scope and gates; remove current contradictory serial-only law only for new semantics. |
| A02 | A01 | F03,F04,F20 / D01 / I01,I02 | Implement canonical plan graph/dependency materiality and task conflict/resource declarations; adapt authoring prompts, parser, signed block and R3 checks, exact approval reconstruction. Remove new-plan eligibility-only assumptions. |
| A03 | A01,A02 | F05,F21 / D02 / I02,I04 | Separate complete closure integrity/freshness from minimum task/role projection; bind exact source/range/input hashes, required refs and permissions; replace broad prompt rendering without dropping mandatory authority. |
| A04 | A01,A02 | F12,F18,F20 / D06 / I08,I09,I17 | Implement required versioned contract persistence and migration/capacity config, exact claim/lineage facts only if not derivable; preserve historical and active-state policy; update installer/catalog. |
| A05 | A02,A04 | F07,F08,F09,F10,F21 / D04 / I05,I06 | Implement canonical effective input/ancestor composition and scoped delta custody, deterministic aggregate patch/tree reconstruction; remove immutable-baseline-only workspace assumption for new tasks while retaining Approval baseline identity. |
| A06 | A03,A04,A05 | F01,F02,F06,F07,F18 / D03,D06 / I03,I04,I09 | Implement bounded coordinator and atomic task/Run claim, ready-set/capacity/conflict arbitration, async refill, separate isolated sessions and per-Run cancel; remove global execution exclusion from new semantics, not state writer. |
| A07 | A05,A06 | F09,F10,F11,F12,F20,F23 / D05 / I06,I07,I08 | Implement exact task/integrated validation, aggregate completion, targeted retry/remediation, recovery and stale/cancel lineage; extend QA finding/retest and exact acceptance admission. Remove singular aggregate recovery and local-pass-implies-aggregate assumptions. |
| A08 | A04,A06,A07 | F13–F18,F20 / D07 / I09,I10,I13,I14 | Extend canonical command/observation API and browser-safe pure projections, query identities/invalidation and CLI/settings integration; eliminate global current-task selector and singular action assumption for new semantics. |
| A09 | A08 | F13,F14,F18 / D07 / I11,I12,I15 | Implement queue/cross-project compact activity, derived PLAN/readiness/Approval review and capacity settings within existing UI; preserve navigation, scope and Markdown authority. |
| A10 | A08 | F15,F16,F17,F20 / D07 / I13,I14,I15 | Implement multi-task master/detail, scoped controls, per-task Run/validation/attention, integrated Acceptance/Complete and evidence; update derived reference atlas and remove obsolete singular presentations. |
| A11 | A01; mechanism tests parallel with A02–A10; final scenario binding A07–A10 | F01–F23 / D08 / I15–I17 | Extend existing required verification inventory, actual pinned simulation isolation and installed productive scenarios, negative cases, metric runner and permanent manifest/CI/release/retry obligations; no fixture shortcuts. |
| A12 | A01–A11 | F01–F23 / D01–D08 / I01–I17 | Reconcile all permanent owners, exact integration closure and protected history; final exact-candidate integrated gates, independent review, install, efficiency and QA; operator acceptance and release boundary. |

The source dependency graph is not a prescribed serial wave sequence. A03 and A04 can proceed independently after admitted shared contract design; A05 consumes necessary contract/custody outputs; A06 consumes those and context; A07 consumes execution/composition; A08 binds settled commands/projections; A09 and A10 can proceed independently with explicit shared UI owner coordination. A11 harness investigation and scenario authoring parallelize with owned source tasks, actual final scenario closure depends on complete affected implementation. A12 is join. R3 must reevaluate avoidable dependency edges and shared-file/semantic conflicts; no concurrent mutation of common owner without explicit decomposition. If existing runtime cannot transport dependent candidate bytes, use approved external repository delivery or cumulative native signed task steps as governed; no self-bootstrap or fabricated authorization.

## Requirement/design traceability

| Requirements | Implementation ownership |
|---|---|
| F01–F04 | A01,A02,A06,A11,A12 |
| F05 | A03,A06,A11,A12 |
| F06–F08 | A02,A05,A06,A11,A12 |
| F09–F10 | A05,A07,A10,A11,A12 |
| F11–F12 | A04,A06,A07,A08,A11,A12 |
| F13–F14 | A08,A09,A11,A12 |
| F15–F17 | A07,A08,A10,A11,A12 |
| F18 | A04,A06,A08,A09,A11,A12 |
| F19 | A11,A12 (R1/R2/DESIGN establish baseline and thresholds first) |
| F20–F23 | A01–A08 as applicable; A10–A12 final historical/protection/acceptance |

See DESIGN I01–I17; each row has task owners above. R3 checks exact bidirectional trace against accepted successor, not counts alone.

## Module ownership/decomposition constraints and architecture-feedback checkpoints

Core owns pure policy, graph/context selection, canonical contracts and derived lifecycle/observation; daemon owns orchestration and admission/transaction coordination; shell owns Git, provider, storage, configuration and other external effects; existing Workbench component/interaction owners consume canonical facts. No new service-class layer, DTO shape, parallel state, duplicated lifecycle or authority resolver. Every new module requires admitted responsibility/edge and unconditional architecture fitness. Scope forecast is not a path whitelist; only architecture-preserving variance allowed by S9. Material new owner, public contract, state, dependency or effect changes return to DESIGN/PLAN. Per architecture-affecting milestone author and execute applicable required fitness/type/targeted proof under actual approved cadence; no implementation progresses past a required checkpoint on unproved architecture. In A02–A08, specifically check canonical schema/ownership after graph, projection, persistence, composition, admission, lifecycle and transport changes; A09/10 check component and state semantics; A11/12 integrated proof cannot replace these checkpoints.

## Expected production and test/validation surface

| Work package | Production/doc forecast (revalidate paths at accepted successor) | Required completion evidence and test surface |
|---|---|---|
| A01 | docs/product/system-brief.md; requirements/lifecycle, specification, context, Workbench, readiness, validation, document system; architecture/control-plane, technical, OpenCode, Workbench; contracts/decisions; manifest | Owner/ref uniqueness, retained pins and unchanged history; current catalog and stage template conformance, R2/R3 exact trace. No duplicate owner. |
| A02 | core/contracts.ts, core/work-item-source.ts, core/execution.ts, core/governance.ts, daemon/stage.ts, authority.ts; relevant validation/catalog | Pure graph/semantic constraints tests; malformed/cyclic/missing edges, serial legacy parse, false READY, exact roundtrip, context material trace. |
| A03 | daemon/authority.ts, run.ts, execution.ts; core authority selection/canonical owner; shell/opencode.ts only admitted projection consumer | Actual prompt/role/source/range and cross-project negatives; corrupt/missing refs, required closure integrity, retained pin and tool instruction isolation. |
| A04 | core/contracts.ts, shell/sqlite.ts, config.ts, runtime.ts, setup.ts, installer.ts, catalog/package scripts, daemon/settings.ts | Genuine post-UAT predecessor migration, rollback, retained hash/readback, stale/late result fencing, settings invalid/valid and lower-capacity behavior, packaged current/retained pins. |
| A05 | shell/repository.ts, core/execution.ts, contracts.ts, daemon/execution.ts, validation.ts, authority.ts as owning consumers | Real Git baseline/ordered/material/diamond, patch/mode/rename/delete/conflict negatives, unique ancestry, exact input and task delta scope, independent same-repo workspaces. |
| A06 | core/execution.ts, lifecycle.ts, daemon/coordinator.ts, execution.ts, run.ts, settings.ts, shell/sqlite.ts, opencode.ts, runtime.ts | Real synchronized concurrent claims and sessions, capacity/fairness/refill, provider limit, duplicate/stale starts, conflict and same-repo safe overlap, no cross-session cancellation. |
| A07 | core/lifecycle.ts, execution.ts, contracts.ts, daemon/coordinator.ts, execution.ts, validation.ts, authority.ts, server.ts, shell/sqlite.ts | Individually passing/joint failure, descendant invalidation, unaffected reuse, no-op/mixed, actual gate union, bounded retry, restart/late results, approval-wide vs task-local cancel, exact Acceptance negative. |
| A08 | daemon/server.ts, cli.ts, core/lifecycle.ts, core/contracts.ts, ui/src/http.ts, query-keys.ts, workbench-presentation.ts | Exact action identity, stale/conflict/duplicate requests, concurrent refresh, historical read-only, authorization/permission, no duplicated UI state. |
| A09 | ui/src/WorkItemQueue.tsx, app.tsx, DocumentWorkspace.tsx, ReadinessWorkspace.tsx, SignoffReview.tsx, SettingsWorkspace.tsx, WorkItemIdentityRow.tsx, existing primitives | Rendered all defined queue/planning/readiness/settings states; exact consent, graph/currentness, project switch, capacity/draining, keyboard, responsive and themes. |
| A10 | ui/src/ExecutionWorkspace.tsx, WorkItemWorkspace.tsx, AcceptanceWorkspace.tsx, RunEventTimeline.tsx, EvidenceViewer.tsx, WorkItemContext.tsx, TerminalResult.tsx, WorkflowRail.tsx, primitives/theme/reference owners | Actual concurrent state/action identity, blocker/history/focus, stale/missing proof, integrated/retained QA and retest, wide/medium/narrow and Light/Dark/System rendered acceptance. |
| A11 | tests/architecture.test.ts, core/daemon/shell/sqlite/opencode/browser/productive-certification, required runner/inventory, Drive/controller and installer, manifest and CI/release owners | All required named constituents bound to actual effect and exact report; missing tools/partial/skip/nonrecursive gate negatives; observed simultaneous sessions and actual installed effects; repeatable performance data. |
| A12 | Canonical docs/manifest/catalog, changelog, existing proof owners and required gates; no unrelated mutations | Exact candidate ancestry/tree/SOURCE_COMMIT, complete F/I coverage, zero unresolved decisions or material defects, measured thresholds, V0–V7 and composed proof, independent QA and exact applicable acceptance. |

Exact task scope, exclusions, allowed semantic owner/edges, gate IDs, authorityRefs, acceptanceRefs and concernIds must be bound before signed PLAN. Review every I01–I17 producer/carrier/consumer, public ingress, automatic transition, and evidence binding; amend plan if any required consumer missing.

## Required deletions/replacements

Remove obsolete global exclusion, single-owner scheduling, eligibility-only semantics for new task schema, broad role prompt projection, stale global manual/QA/recovery checks, singular UI ownership and incomplete aggregate proof only at their current canonical owners. Retain historical reader/behavior under immutable pins as required. Remove superseded handlers/selectors/styles/tests that would create duplicate meaning, not unrelated coverage or historical evidence. Replace only changed test propositions with their newly authorized equivalents and add positive/negative real path proof. Do not delete valid isolated tests merely because new productive proof is required.

## Completion evidence

Each task's completion is exact admitted authority, source and review evidence, actual scoped diff, required tests/checkpoints, downstream integration and no unresolved material issue. A12 requires full technical verification, independent semantic/architecture/minimum-change review, post-reconciliation integrated candidate, installed actual application, independent QA and applicable human acceptance; no approval implied by PR merge or CI. Preserve original UAT proof independently and rerun affected regression evidence against final successor.

## Minimum-change forecast

Expected material changes: P2–P6 current owners and retained pin/version semantics, canonical graph/task and candidate/Run evidence contracts, additive migration if required, config capacity, scheduler, authority context projection, repository composition, validation/QA, HTTP/CLI, Workbench and reference atlas, verification tooling and install catalog. No dependency expansion assumed; prove pinned existing integration support or return to DESIGN. No distributed state, new UI platform, separate task service, shared workspace or delivery automation. Exact post-UAT diff forecast and historical protection list must be established before sign-off. Protect original signed artifacts and PR #92 scope; changes to unrelated files require proper authority, not convenient task scope expansion.

## Verification contract

Use authoritative manifest gates at exact candidate and required checkpoint boundaries, including dependency lock/typecheck/architecture/test/build/browser where applicable, actual installed productive certification and V0–V7, independent semantic/minimum-change and composed verification. Current and retained versions, installer/bootstrap, real Git, exact source-aware authority, native pinned OpenCode, actual HTTP/CLI, browser and release retry all integrate.

| Case group | Required observations | Owner |
|---|---|---|
| C01 both concurrency dimensions | synchronized overlap of ≥2 tasks in one plan and another plan, same and separate projects, actual independent sessions/workspaces | A06,A11 |
| C02 graph and capacity | independent ready work, ordering/material edge, diamond, cycles, conflict refusal, saturation/refill/fairness, no duplicate admission | A02,A05,A06,A11 |
| C03 authority/context | complete signed integrity, minimal role prompt, missing/tampered/stale/cross-origin negatives, actual native instructions | A03,A11 |
| C04 composition/proof | exact input/output, unique ancestor, scoped delta, incompatible patches, mixed no-op, locally passing/joint failing candidate, exact composed gates | A05,A07,A11 |
| C05 recovery | task-local retry/cancel and WorkItem-wide cancel/stale, unaffected continuation, restart/late race, provider loss, exact QA/retest invalidation | A04,A06,A07,A11 |
| C06 migration/setup | genuine predecessor schema, current/retained approval, rollback, capacity/readiness and actual install/catalog | A04,A11,A12 |
| C07 UX/commands | all D07 surfaces and variants, exact current/historical actions, project switch, focus/dirty/polling, responsive/themes, rendered atlas | A08–A11 |
| C08 efficiency | matched representative serial/parallel and broad/minimal context comparison with raw measured tokens/timing/verification/quality; exact R2 thresholds | A11,A12 |
| C09 delivery/protection | all required manifest gates/CI/retry actual nonvacuous evidence, no scope/history drift, no implicit publishing, final acceptance identity | A01,A07,A11,A12 |

Tests at owning boundary must include deterministic pure tests, actual Git/database and provider native effects, real command and automatic transitions, failure/recovery and rendered user behavior. Simulation certifies reproducible mechanisms; measured production token economy requires actual provider usage observations. No skipped required case, fixture-only success or count-only coverage. No fixed target without post-UAT measurements.

## Canonical order-tasks block

**Intentionally absent from this preparatory draft.** A native signed block cannot be safely derived until the accepted successor, exact authority and resolved DESIGN exist and the actual implementation environment is admitted. The completed PLAN must contain exactly one canonical block under the then-current schema with all mandatory exact fields and no duplicate executable task representation. If the enabling work must be executed externally, explicitly govern its repository scope and delivery under current canonical rules, without manufacturing a native approval. R3 must independently check exact scope, dependencies, owner/consumer closure, thresholds, actual implementation feasibility and zero unresolved material decisions. No READY_FOR_SIGNOFF is issued here.
