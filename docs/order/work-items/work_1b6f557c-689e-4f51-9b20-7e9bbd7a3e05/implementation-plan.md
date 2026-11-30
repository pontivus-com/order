<!-- Order template: change-plan-v2; authority: GW-DOC-LIFECYCLE-CONTEXT-V2, GW-DOC-CANONICAL-CONTRACTS-V2, GW-DOC-SPECIFICATION-STANDARD-V2 -->

# 0.6.0 parallel execution and governed instructions — consolidated implementation specification

**Status:** preparatory PLAN; not admitted PLAN/P7. Source observations are revision-bound in R1. Admission follows the readiness conditions below.

## Exact task units/dependencies/objectives

Use the external campaign working-branch route on the accepted `release/v0.6.0` successor under the Work request and `GW-DOC-PUBLIC-REPOSITORY-DELIVERY` §2. A01–A05 allocate the R2/DESIGN delta; the batch register allocates physical write ownership. Native task independence and mandatory P7 checkpoints remain governed by `GW-DOC-LIFECYCLE-CONTEXT` and `GW-DOC-SPECIFICATION-STANDARD`; do not manufacture native Approval or use the unimplemented runtime to bootstrap itself. The verification contract governs execution cadence.

### A01 — Canonical realization, PLAN/R3 and shipped methods

**Depends on:** accepted post-UAT successor and admitted R2/DESIGN with exact D05.7 content; F01,F02,F05 / D01.2,D05.1–2,D05.7.

**Objective and execution:** apply D01.2, D05.1–2 and D05.7 to the current canonical owners (system-brief, work-lifecycle, specification-standard, lifecycle-context, execution-control-plane, technical-architecture, canonical-contracts, Workbench UX/component/Markdown requirements, OpenCode integration and installation/config/evidence). Replace obsolete global serial and single-owner propositions; establish the new lifecycle-context semantic version, reconcile current runtime/template/catalog selectors and preserve retained pins. Realize mandatory PLAN/R3 questions and deterministic validation independently of editable method prose. Materialize the exact D05.7 resource at resources/agent-instructions.json and register it with existing packaging, manifest and fitness owners. Reconcile current refs/concerns/catalog; do not replace existing owners or invent graph or installer semantics.

**Expected production surface:** B-DOC current authority/ref/manifest and resource changes; B-CORE authority-selection and work-item-source templates; B-DAEMON stage.ts taskContract, stageConformanceQuestions and conformance path, authority.ts validateTaskDefinitions and existing parser admission; B-SHELL catalog/package/installer as required. A03 owns instruction assembly.

**Required test source:** existing core.test.ts/daemon.test.ts/architecture.test.ts, catalog/retained pins and packaged resource tests. Valid baseline-independent and legitimate coupled tasks; reject needless dependencies, semantic/effect overlap, cross-candidate bytes, missing refs/gates and unresolved decisions; mandatory questions remain even with altered planning/QC method. Assert shipped resource exact key/reference coverage and bytes against D05.7; existing tests/agent-instructions.test.ts owns exact resource and selector proof. **Source completion:** exact admitted canonical owner/refs, mandatory conformance and resource content realized; no worker-created requirements or new runtime.

### A02 — Existing coordinator, lifecycle and concurrent effect ownership

**Depends on:** admitted A01 design/contract decisions; source integration follows the batch register; F01,F04,F05 / D01.1,D03.1,D04.1–2,D05.3.

**Objective and execution:** realize D01.1/D03.1 across the existing pure execution/lifecycle policy, admission transactions, task-ID drive supervision, provider/gate effects and runtime drain. Remove singleton admission and lifetime tick exclusion; replace the global blocked/running assumptions at their owners. Reconcile exact Start/Resume/cancel/retry/QA, slot refill, aggregate finalization and currentness at every producer. Preserve D03.1 recovery/fencing and A03's atomic instruction-binding admission boundary, including legacy continuation. A04 consumes exact command and observation contracts; D04.2 owns effect-isolation proof. Existing TickResult/CLI response remains dispatch acknowledgment.

**Expected production surface:** B-CORE executionResumeIsAllowed, aggregate/eligibility, transitionWorkItem; B-DAEMON driveExecutionTask, runCoordinatorTick, startCurrentExecutionTask, cancelRun, resumeWorkItem, recoverInterruptedRuns, scheduler and transient drive ownership; execution.ts currentRunningTask, startExactExecutionTask, startEligibleTask, continuationForRunningTask, runAcceptsFinalization, setWorkItemExecutionBlocked, blockOldApprovalAndReturn, publishCandidate, completeExecutionAggregate and startProviderForExecutionRun; run.ts failure/late events, validation.ts V0–V7/checkpoints, readiness/mutation/drain in settings/opencode-account/server, work-item-source reconciliation and authority sign-off/QA. B-SHELL sqlite transactions, existing process AbortSignal and only proven necessary provider isolation changes.

**Required test source:** existing core/daemon/sqlite/process/opencode tests; synchronized four-task two-Approval same-repo and across-repo overlap, capacity/refill/dependency/duplicate/stale rejection, local blocker/cancel/late effect, every D03.1 transition (mixed ACTIVE/BLOCKED, last eligible sibling, two finalizers, all-no-op, QA, stale new Approval), delayed admission/gate effects, source/config/account mutation in role gap, shutdown/restart/no stranded drive. Retain existing core/execution/recovery and daemon source drift/admission/cancel/QA scenarios. **Source completion:** all concurrent state/effect paths implemented and reviewed, test bodies authored; no global unrelated serialization or composition.

### A03 — Signed context, independent instruction configuration and exact invocation custody

**Depends on:** admitted A01 decisions and exact A02 interfaces; shared daemon ownership is sequential within B-DAEMON; F02,F03,F05 / D01.2,D02.1–2,D05.1–4,D05.7.

**Objective and execution:** realize D02.1a's immutable signed material selector and legacy/new contextHash interpretation; remove only demonstrated sibling-only injection. Implement D05.1–3a canonical instruction resource/config/evidence contracts, state-root storage, expected-hash save, exact selection and retained causal binding. Replace duplicated editable method prose in D05.4 assembly owners and extend the actual productive/repair transport for D05.4a evidence custody. Integrate with A02 admission, recovery and legacy QA; expose exact Settings command implementation for A04 HTTP/client binding. Preserve full signed closure/protection, mandatory protocol and native Console capability boundary as specified in DESIGN.

**Expected production surface:** B-CORE contracts, governance and authority-selection; B-DAEMON authority.ts signedCriterionResolver, signedAuthorityMember, verifyApprovalClosureBytes, stageArtifactAuthorityRefs, approvalContext/approvalContextForRun; run.ts renderArtifacts, writeRunEvidence, readEvidenceRef, recordProviderDiagnostics; stage.ts startStageRun/stagePrompt; execution.ts createExecutionRun, executionPrompt and ordinary/manual/QA/continuation ingress; settings.ts method state/save. B-SHELL config.ts/statePaths atomic storage and runOpenCodeTurn→runPromptToText→promptWithReconciliation callback in opencode.ts; existing archive owner where required.

**Required test source:** core.test.ts/daemon.test.ts/opencode.test.ts and existing config/evidence/installer tests: exact retained pin and signed manifest selection, dual origin, required/common/concern/gate/closure refs, legacy vs new hash, missing/ambiguous/changed member, omitted sibling, full AGENTS/protection; every stage/role/QA key; exact required/conditional selectors, inactive disconnected/renamed concern, duplicate/missing refs, unrelated/mixed dedup, expected hash/invalid bytes, concurrent Save vs admission; stage reply/task retry/QA/legacy/restart root and references, transactional rollback/orphan refusal, prepared-before-send/transport retry/repair/unconfirmed/crash/late effect, exact EvidenceRef and historical unavailable. Preserve mandatory questions/output/permissions/gates with edited methods. **Source completion:** deterministic request assembly, causal identity, evidence custody and exact API contracts implemented and source-reviewed.

### A04 — Existing Workbench and two Settings surfaces

**Depends on:** frozen A02/A03 interface and projection contracts; source integration follows the batch register; F04,F05 / D04.1,D05.2a,D05.3a,D05.5.

**Objective and execution:** realize D04.1 exact Resume and current task/Run observation in the existing Queue, Implementation, rail, Context and Acceptance consumers. Replace singular presentation/command assumptions, use existing query keys/cache/cadence and prove request bounds. Realize D05.2a/D05.3a/D05.5 through Skills and Workflows Settings destinations, existing Markdown editing, one whole-config save/dirty owner, exact project/concern choices, and Technical Context/EvidenceViewer read-only invocation inspection. A03 supplies backend config/evidence; reuse its canonical contracts and existing authentication. Inspect actual consumers and update only affected ones.

**Expected production surface:** B-CORE deriveExecutionOwner, deriveValidationBoundary, deriveObservationCoherence, deriveRecoveryDisposition (with A02); B-DAEMON server.ts exact Resume and /api/settings/agent-instructions GET/PUT; B-UI http/query-keys, existing workspace/queue/rail/context/evidence/settings/Markdown components and WorkbenchSettingsLayout/master/detail primitives. Resolve exact project/manifest choice, dirty-navigation and all remaining Acceptance/WorkflowRail consumers at existing owners.

**Required test source:** existing workbench-presentation/core/daemon/browser tests; all D04.1 states including concurrent stale selection/command race, validation selected task, multiple blockers, unchanged stage/Acceptance/history; request-count/visible query cleanup; separate Settings destinations/selection, shared prompt and independent assignments, stale save preserving buffer, one config edit conflict, inactive selector removal/reselection, actual evidence/current/historical/legacy and auth; responsive/theme/keyboard/focus/dirty navigation. **Source completion:** exact controls and two independent edit surfaces implemented, existing layout and state owners preserved.

### A05 — Existing verification, integrated certification and acceptance evidence

**Depends on:** A01–A04 contracts for test authoring; S3 source reconciliation for executable proof. F01–F05 / D01–D05.

**Objective and execution:** implement the independent-case contract and existing harness extensions in the verification section. Author missing case bodies for A01–A04 and extend actual Drive registry/controller correlation for D04.2 and D02.2 proof. Allocate D05.6 matched original/enriched method qualification and exact applicability cases, and D04.1/D05.5 rendered and installed cases; complete D05.3–4a custody before claiming method quality evidence. Execute only through the final verification order.

**Expected production/test surface:** B-CERT runner, inventory, report and productive harness; B-UNIT/B-BROWSER/B-FITNESS respective case owners; B-SHELL installation/package owner and B-DOC manifest/derived assets where required. **Completion:** exact final technical evidence and independent human acceptance under the verification contract.

## Requirement/design traceability

| Requirement | Design | Owning steps |
|---|---|---|
| F01 | D01.1,D03.1,D04.2 | A01,A02,A04,A05 |
| F02 | D01.2,D05.4 | A01,A03,A05 |
| F03 | D02.1/1a/2,D05.4 | A03,A05 |
| F04 | D04.1,D03.1 | A02,A04,A05 |
| F05 | D05.1–7 | A01,A02,A03,A04,A05 |

R2 acceptance criteria own required outcomes; DESIGN owns technical proof protocols; A01–A05 allocate test source and the verification contract allocates execution.

## Delegation and physical write-ownership register

Apply `GW-DOC-SYSTEMS-GOVERNANCE-PYRAMID-V1`, `GW-DOC-TECHNICAL-ARCHITECTURE`, `GW-DOC-MINIMUM-CHANGE-V1` and AGENTS.md. This register alone allocates physical write ownership. Before R3/dispatch, resolve the actual tracked and necessary new paths from the accepted successor, record the exact baseline and sorted duplicate-free path→batch inventory. Forecasts are not wildcard permission. Additions/transfers require reviewed PLAN change before mutation, including necessary same-layer decomposition; register new production modules in fitness in the same coherent change. Preserve signed history. Qualify every path, including distinct src/daemon/runtime.ts and src/shell/runtime.ts. Assign shared test helpers once by actual effect/consumer.

| Batch | A-step allocation and exclusive physical owners | Source deliverable and dependency |
|---|---|---|
| B-DOC | A01/current canonical reconciliation; admitted docs, addendum artifacts, retained-version creation, resources/agent-instructions.json, pontivus-order.toml, CHANGELOG.md; CI workflow only if required for the delivery target | Maintain exact path register and authority/ref/resource/proof handoffs; reconcile manifest with B-CERT and enforcement with B-FITNESS. |
| B-CORE | A01–A04 pure policy/contracts; affected src/core/authority-selection.ts, work-item-source.ts, execution.ts, lifecycle.ts, contracts.ts, governance.ts and justified same-layer core splits | Publish reviewed canonical signatures and pure-policy semantics before dependent integration. |
| B-SHELL | A01–A03 effects; affected src/shell/sqlite.ts, process.ts, config.ts, runtime.ts, opencode.ts, authority-catalog.ts, authority-bytes.ts, repository.ts and project/work-item source or file-write owners only as needed; src/installer.ts, scripts/generate-authority-catalog.ts, scripts/package-release.ts and package.json only for necessary package/command changes (B-CERT/B-BROWSER supply exact command proposals; no version/dependency change by inference) | Agree core/daemon interfaces first; hand off effect and package implementations. |
| B-DAEMON | A01–A04 daemon integration; affected src/daemon/authority.ts, stage.ts, execution.ts, coordinator.ts, run.ts, validation.ts, settings.ts, server.ts, runtime.ts, opencode-account.ts and work-item-source.ts; src/cli.ts only if required by D01.1 | Shared-owner integration follows S2. |
| B-UI | A04; affected ui/src/ExecutionWorkspace.tsx, WorkItemWorkspace.tsx, WorkItemQueue.tsx, app.tsx, workbench-presentation.ts, WorkItemContext.tsx, EvidenceViewer.tsx, SettingsWorkspace.tsx, http.ts, query-keys.ts, MarkdownEditor.tsx, MarkdownSourceEditor.tsx, WorkflowRail.tsx, AcceptanceWorkspace.tsx and existing primitives only where actual consumer changes require them; derived Workbench reference assets remain B-DOC | UI handoff follows S2. |
| B-UNIT | A01–A04 required regression and contract test source; affected existing agent-instructions.test.ts, core.test.ts, daemon.test.ts, shell.test.ts, sqlite.test.ts, process.test.ts, opencode.test.ts, installer.test.ts, order-migration.test.ts, workbench-presentation.test.ts and other affected ordinary suites (excluding B-CERT/B-BROWSER/B-FITNESS owners) | Own entire test files; collect A01–A04 assertions/fixtures from source owners. |
| B-CERT | A05 required productive test/harness source; required-case-inventory.ts, certification.test.ts, productive-certification.test.ts, run-required-verification.ts, run-required-gate.ts, required-report.ts/required-report.test.ts, drive-scenario-contract.ts, opencode-drive-controller.ts, run-drive-scenario.ts, run-stage-certification.ts, console-protocol-fixture.ts, packaged-candidate.ts and existing relevant fixtures/helpers; vitest.config.ts if required for exact case invocation | Own A05 harness and independent-case contract implementation; coordinate manifest and fitness handoffs. |
| B-BROWSER | A04/A05 browser proof source; browser.spec.ts, e2e-server.ts, playwright.config.ts and existing browser-only fixture owners | B-DOC owns tracked derived atlas updates from admitted evidence. |
| B-FITNESS | A01–A05 architecture/governance enforcement source; tests/architecture.test.ts and any existing dedicated fitness owner | Register actual new module/edge and resource coverage; preserve exact historical UAT proof against the accepted predecessor and add explicitly governed post-UAT exact-delta enforcement if current sensor requires it. B-DOC owns the scope inventory; B-FITNESS owns its mechanical pin, coordinated in one audited commit where required. Never widen old UAT scope silently, exempt arbitrary paths or weaken existing assertions. |

### Source dispatch and integration order

- **S0 — admission:** satisfy readiness conditions; freeze owner decisions, types/signatures, route/evidence contracts and required-case mapping before source dispatch.
- **S1 — parallel foundation:** B-DOC/B-CORE deliver the admitted canonical and pure foundation source against frozen owner/interface decisions; B-SHELL, B-UI, B-UNIT, B-CERT, B-BROWSER and B-FITNESS may author disjoint source against those reviewed contracts. B-DAEMON begins A01 and preparation against agreed interfaces. No worker assumes unavailable runtime capability or unreviewed interface changes.
- **S2 — ordered source realization:** integrate B-CORE/B-SHELL handoffs into B-DAEMON; complete its ordered shared-owner changes A01–A04, then B-UI consumer integration. Other independent test/fitness source proceeds concurrently; send necessary interface correction to its owning batch, do not copy a local substitute.
- **S3 — final source reconciliation:** integrate every batch, reconcile canonical owners, catalog, manifest, case inventory, architecture registration and changelog; complete the independent-case source audit. Coordinator independently audits the full diff and traceability and freezes the candidate for A05.

For each delegation identify batch, A-step/D-section, exact allowed paths, input revision, interface dependencies, deliverable and source exit. Workers return changed/deleted paths, governing refs, source evidence, test source IDs, blockers and handoffs. Coordinator reviews actual diff before admission and integrates detached local worktrees/patches on the designated campaign branch. Contract or material architecture changes return to the responsible DESIGN/PLAN owner under S8–S10.

## Expected production and test/validation surface

A01–A05 and the batch register allocate expected production/test surfaces. Compute the gate union from the accepted manifest and affected concerns, including the bounded resource path and authority-required gates under `GW-DOC-VALIDATION-STANDARD`. Bind the post-UAT scope proof to the retained UAT predecessor before dispatch.

## Required deletions/replacements

See required replacements in A01–A04 and harness remediation in the verification contract; R2 owns exclusions and DESIGN owns preservation.

## Completion evidence

S3 supplies source completion evidence; A05 supplies executable and independent acceptance evidence. Source completion is not PASS.

## Minimum-change forecast

The minimum-change forecast is A01–A05's existing-owner extensions and DESIGN I01–I18 dispositions; apply `GW-DOC-MINIMUM-CHANGE-V1`. Material variance returns to its owner.

## Verification contract

**Independent test execution — mandatory anti-bundling rule.** Every unit, regression, integration, productive certification, browser and installation case must be directly executable by exact registered identity (ordinary tests: suite path and test name). One coherent scenario may contain only steps causally necessary for its proposition; never bundle unrelated propositions. Reuse fixture code, immutable candidate artifacts and necessary setup, not another case's execution, mutable state, cached result or omnibus report. Each invocation provisions only its own necessary effects, isolates mutable state/processes/credentials/workspaces and cleans up on success, failure, cancellation and timeout. The existing inventory/runner must resolve and enumerate exact selectable identities, suite/entry point, applicable fixture and environment prerequisites, bounded timeout and report destination; document the actual standalone invocation. Reject missing, unknown or ambiguous standalone selection before starting effects; no substring match that executes extra cases. A non-provider case must not require OpenCode/Drive, and a non-browser case must not require Chromium or a browser server unless its own proof requires them. Reuse immutable build artifacts where applicable. Configuration is invocation-local, not a new product Settings or persistent registry.

**Scripted aggregation is the sole permitted bundling.** The existing manifest gate/CI automation invokes the same standalone cases and assertions for full verification; safely isolated cases may overlap, serialization requires a demonstrated shared effect. Each case supplies its own fresh report bound to exact candidate/patch, case, applicable tool/environment and invocation. The existing outer gate and report validator enforce the no-filter full-gate entry point and exact required inventory: reject missing, duplicate, unknown, skipped, stale, failed or identity-mismatched results; a selected case is never complete-gate PASS. Preserve ordinary regression coverage, clean candidate, pinned toolchain and bounded timeout/retry. No parallel registry, framework, runner or proof system.

**Required harness remediation and source exit.** B-CERT extracts standalone case invocation from tests/run-required-verification.ts without changing its full-gate admission boundary, and removes the shared stageEvidence()/tests/run-stage-certification.ts scenario dependency in tests/productive-certification.test.ts and analogous forced coupling. Adapt tests/required-case-inventory.ts, required-report.ts and run-required-gate.ts at their existing owners. Retain the unfiltered required manifest gate and provide explicit standalone selection through the existing harness, not an alternate certification path. Preserve each OC/PV, independently maintained OpenCode integration and installer constituent identity and assertion; use shared helpers for case-specific flows. B-UNIT and B-BROWSER implement independence in their suites; B-BROWSER removes unconditional fixed-port/shared-state coupling between playwright.config.ts and tests/e2e-server.ts, using per-invocation server address/state and cleanup where concurrent execution is supported. B-DOC reconciles manifest/authority and B-FITNESS enforces the boundary. Author positive exact selection (including slow/fault isolation and execution without unrelated prerequisite tooling), fixture independence/order, bounded timeout and cleanup, individual report attribution including failed setup, and negative missing/duplicate/mismatched/filtered aggregate proof. At S3 audit every existing and new required identity and affected ordinary case against its standalone command, case-local configuration/prerequisites and proof owner; no missing or unassigned case.

**Final-only execution boundary.** S0–S3 are source authoring and review only: source inspection, exact-reference/schema/diff checks, owner/dependency analysis and inventory reconciliation. No executable tests, typecheck/build, architecture fitness, provider probes, installation, migration, browser, benchmark or CI until A05. If higher authority or an actual signed P7 task requires intermediate executable checkpoints, resolve the delivery-route conflict before dispatch; never waive the checkpoint.

After S3, execute A05 under `GW-DOC-VALIDATION-STANDARD` on the frozen candidate. F1–F5 label delivery phases, not canonical V0–V7 or R2 F01–F05; respect the existing runner's mandatory prerequisite order:

1. **F1 candidate and static gates:** exact baseline and frozen campaign candidate identity, dependency-lock, typecheck, architecture and required scope/ancestry/retained-pin fitness. Verify all required test identities, manifest gate union and packaged resource registration.
2. **F2 focused mechanics and feasibility:** execute existing unit/contract/regression owners (including migration/installer transaction where assigned by existing runner), D04.2 actual pinned provider and gate-effect isolation proof on the integrated candidate. Stop on an unsafe mechanism; return material incompatibility to DESIGN, not a test relaxation.
3. **F3 integrated product:** build/package and execute existing required productive/integration certification in its governed dependency order; prove R2 F01–F05 including D03.1 lifecycle, D05.6 qualification and D02.2 matched measurements. Do not infer live behavior from fixture-only evidence or claim unavailable tokens.
4. **F4 rendered and installed proof:** execute the existing browser/atlas and installed-product/upgrade verification on the exact candidate using the established harness order; canonical clean-checkout install and source identity/readiness, independent technical review.
5. **F5 independent human QA:** only after all required technical proof is complete, present exact installed candidate for operator review, findings, retest and acceptance; no self-certification or release.

One coordinator owns final verification and report custody. No batch commits, pushes, candidate/config changes or competing required sessions while any required case is in flight. Preserve individual failure evidence, attribute the earliest owner and stop affected downstream proof. After owning-batch correction (or renewed DESIGN/PLAN/R3 for a material decision), review and freeze the successor; retest the smallest affected standalone case(s) first. Complete invalidated/required proof on the exact final candidate under existing gate law; reuse only identity-valid evidence. No test weakening, gate bypass or fabricated PASS. Public integration to master requires complete required evidence against the exact PR merge candidate and operator disposition.

### Readiness conditions

The prior [G01–G11 review disposition](https://github.com/pontivus-com/order/blob/a2b0139c23a55a5034daa5fd9f4e041e7bcd3a7b/docs/order/work-items/work_1b6f557c-689e-4f51-9b20-7e9bbd7a3e05/implementation-plan.md#L95-L109) is historical traceability, not another task or status register. The current requirements/design/task mapping above owns coverage.

Before admission, satisfy the Work request's predecessor boundary and resolve current source/owner/version/gate identities; recheck DESIGN I01–I18 producer/carrier/consumer dispositions (not blanket change scope), adopt exact D05.7 content, establish source feasibility of pinned provider/gates and rendered components, and complete the path and proof registers. Independent R3 resolves material authority/design issues and acknowledges empirical risks allocated to final D04.2/D05.6/D02.2 proof, not a passed precondition. Return genuine unresolved preconditions upstream. Bind the admitted external delivery scope or native signed scope where applicable.

## Canonical order-tasks block

Intentionally absent until exact accepted baseline and admitted DESIGN; then bind exact native signed task block with existing contract or expressly admitted integrated delivery mechanism. Do not fabricate a signed task or independent R3 verdict.
