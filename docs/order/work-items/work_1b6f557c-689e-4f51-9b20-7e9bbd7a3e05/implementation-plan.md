<!-- Order template: change-plan-v2; authority: GW-DOC-LIFECYCLE-CONTEXT-V2, GW-DOC-CANONICAL-CONTRACTS-V2, GW-DOC-SPECIFICATION-STANDARD-V2 -->

# 0.6.0 parallel execution and governed instructions — consolidated implementation specification

**Status:** retained A01–A05 traceability, not an executable plan or signed P7. The [integrated PLAN](../work_0f6d97bf-5c9e-4ed7-8f4c-2dd8806d4a21/uat-2026-12-01/implementation-plan.md) is the sole implementation and verification owner.

## Exact task units/dependencies/objectives

A01–A05 record the earlier F01–F06 allocation and proof obligations for reconciliation with the integrated PLAN. Historical batch labels below are provenance, not current write ownership or execution order.

### A01 — Canonical realization, conformance and shipped methods

**Depends on:** D01.2,D05.1–2,D05.7,D06 exact content and owner decisions; F01,F02,F05,F06.

**Objective and execution:** apply D01.2, D05.1–2 and D05.7,D06 to the current canonical owners (system-brief, work-lifecycle, specification-standard, lifecycle-context, execution-control-plane, technical-architecture, canonical-contracts, Workbench UX/component/Markdown requirements, OpenCode integration and installation/config/evidence). Replace obsolete global serial and single-owner propositions; establish the new lifecycle-context semantic version, reconcile current runtime/template/catalog selectors and preserve retained pins. Realize mandatory PLAN/R3 questions and deterministic validation independently of editable method prose. Reuse existing conforming implementation and materialize only the admitted delta; realize the exact D05.7 resource at resources/agent-instructions.json and register it with existing packaging, manifest and fitness owners. Materialize the necessary current ref/concern/catalog and canonical model/readiness/evidence owner replacements under integrated PLAN scope, retaining independently selectable old versions and exact authority pins. Do not replace existing owners or invent graph or installer semantics.

**Expected production surface:** B-DOC current authority/ref/manifest and resource changes; B-CORE authority-selection and work-item-source templates; B-DAEMON stage.ts taskContract, stageConformanceQuestions and conformance path, authority.ts validateTaskDefinitions and existing parser admission; B-SHELL catalog/package/installer as required. A03 owns instruction assembly.

**Required test source:** existing core.test.ts/daemon.test.ts/architecture.test.ts, catalog/retained pins and packaged resource tests. Valid baseline-independent and legitimate coupled tasks; reject needless dependencies, semantic/effect overlap, cross-candidate bytes, missing refs/gates and unresolved decisions; mandatory questions remain even with altered planning/QC method. Assert shipped resource exact key/reference coverage and bytes against D05.7; existing tests/agent-instructions.test.ts owns exact resource and selector proof. **Source completion:** exact admitted canonical owner/refs, mandatory conformance and resource content realized; no worker-created requirements or new runtime.

### A02 — Existing coordinator, lifecycle and concurrent effect ownership

**Depends on:** admitted A01 design/contract decisions; source integration follows integrated PLAN §2; F01,F04,F05,F06 / D01.1,D03.1,D04.1–2,D05.3,D06.

**Objective and execution:** realize D01.1/D03.1 across the existing pure execution/lifecycle policy, admission transactions, task-ID drive supervision, provider/gate effects and runtime drain. Remove singleton admission and lifetime tick exclusion; replace the global blocked/running assumptions at their owners. Reconcile exact Start/Resume/cancel/retry/QA, slot refill, aggregate finalization and currentness at every producer. Preserve D03.1 recovery/fencing and A03's atomic instruction-binding admission boundary, including legacy continuation. A04 consumes exact command and observation contracts; D04.2 owns effect-isolation proof. Apply D06 affected-model readiness in settings.ts/coordinator admission and exact task-local recovery; preserve installation/default proof, common readiness and unaffected refill. Existing TickResult/CLI response remains dispatch acknowledgment.

**Expected production surface:** B-CORE executionResumeIsAllowed, aggregate/eligibility, transitionWorkItem; B-DAEMON driveExecutionTask, runCoordinatorTick, startCurrentExecutionTask, cancelRun, resumeWorkItem, recoverInterruptedRuns, scheduler and transient drive ownership; execution.ts currentRunningTask, startExactExecutionTask, startEligibleTask, continuationForRunningTask, runAcceptsFinalization, setWorkItemExecutionBlocked, blockOldApprovalAndReturn, publishCandidate, completeExecutionAggregate and startProviderForExecutionRun; run.ts failure/late events, validation.ts V0–V7/checkpoints, readiness/mutation/drain in settings/opencode-account/server, work-item-source reconciliation and authority sign-off/QA. B-SHELL sqlite transactions, existing process AbortSignal and only proven necessary provider isolation changes.

**Required test source:** existing core/daemon/sqlite/process/opencode tests; synchronized four-task two-Approval same-repo and across-repo overlap, capacity/refill/dependency/duplicate/stale rejection, local blocker/cancel/late effect, every D03.1 transition (mixed ACTIVE/BLOCKED, last eligible sibling, two finalizers, all-no-op, QA, stale new Approval), delayed admission/gate effects, source/config/account mutation in role gap, shutdown/restart/no stranded drive. Retain existing core/execution/recovery and daemon source drift/admission/cancel/QA scenarios; add D06 common/default/effective readiness separation at existing ingress, selected-model unavailability and unaffected sibling/other WorkItem progression; deterministic Save/account/runtime/admission interleavings with A03. **Source completion:** all concurrent state/effect paths implemented and reviewed, test bodies authored; no global unrelated serialization or composition.

### A03 — Signed context, independent instruction configuration and exact invocation custody

**Depends on:** admitted A01 decisions and exact A02 interfaces; shared daemon ownership follows integrated PLAN T04; F02,F03,F05,F06 / D01.2,D02.1–2,D05.1–4,D05.7,D06.

**Objective and execution:** realize D02.1a's immutable signed material selector and legacy/new contextHash interpretation; remove only demonstrated sibling-only injection. Reconcile D05.1–3a against current source and extend only deficient existing canonical instruction/config/evidence, state-root storage, expected-hash save, selection and causal-binding owners. Remove only remaining duplicated editable method prose in D05.4 assembly owners; reuse conforming D05.4a productive/repair capture and extend only required custody gaps. Implement D06 optional assignment model, pure selection, D05.3a guarded Save and D06 validation, versioned retained binding/reference and prepared evidence, using actual selected role at stage/execution provider start. Integrate with A02 admission, recovery and legacy QA; expose exact Settings command implementation for A04 HTTP/client binding. Preserve full signed closure/protection, mandatory protocol and native Console capability boundary as specified in DESIGN.

**Expected production surface:** B-CORE contracts, agent-instructions, governance and authority-selection; B-DAEMON authority.ts signedCriterionResolver, signedAuthorityMember, verifyApprovalClosureBytes, stageArtifactAuthorityRefs, approvalContext/approvalContextForRun; run.ts renderArtifacts, writeRunEvidence, readEvidenceRef, recordProviderDiagnostics; stage.ts startStageRun/stagePrompt; execution.ts createExecutionRun, executionPrompt and ordinary/manual/QA/continuation ingress; settings.ts guarded assignment Save/validation and server.ts existing HTTP delegation. B-SHELL agent-instructions-config.ts/config.ts/statePaths atomic storage and runOpenCodeTurn→runPromptToText→promptWithReconciliation callback in opencode.ts; existing archive owner where required.

**Required test source:** core.test.ts/daemon.test.ts/opencode.test.ts and existing config/evidence/installer tests: exact retained pin and signed manifest selection, dual origin, required/common/concern/gate/closure refs, legacy vs new hash, missing/ambiguous/changed member, omitted sibling, full AGENTS/protection; every stage/role/QA key; exact required/conditional selectors, inactive disconnected/renamed concern, duplicate/missing refs, unrelated/mixed dedup, expected hash/invalid bytes, concurrent Save vs admission; stage reply/task retry/QA/legacy/restart root and references, transactional rollback/orphan refusal, prepared-before-send/transport retry/repair/unconfirmed/crash/late effect, exact EvidenceRef and historical unavailable. Add F06 exact category/step/role selection, inheritance/reset, unchanged v1 saved document/hash, versioned root/reference and prepared evidence compatibility, stale model save and forced validation/commit interleavings, exact legacy continuation evidence, failed admission diagnostics, unbound stage recovery and crash/restart, actual admitted model and retained selection through retry/repair/role/QA/restart. Preserve mandatory questions/output/permissions/gates with edited methods. **Source completion:** deterministic request assembly, causal identity, evidence custody and exact API contracts implemented and source-reviewed.

### A04 — Existing Workbench and two Settings surfaces

**Depends on:** frozen A02/A03 interface and projection contracts; source integration follows integrated PLAN §2; F04,F05,F06 / D04.1,D05.2a,D05.3a,D05.5,D06.

**Objective and execution:** realize D04.1 exact Resume and current task/Run observation in the existing Queue, Implementation, rail, Context and Acceptance consumers. Replace singular presentation/command assumptions, use existing query keys/cache/cadence and prove request bounds. Verify and close only remaining D05.2a/D05.3a/D05.5 gaps through Skills and Workflows Settings destinations, existing Markdown editing, one whole-config save/dirty owner, exact project/concern choices, and Technical Context/EvidenceViewer read-only invocation inspection. Add D06 model selection to existing AgentInstructionsSettings.tsx Workflows detail, reusing SettingsWorkspace.tsx picker/catalog and the same draft/save owner; expose model provenance in existing Run inspection and correct D06 affected readiness presentation in the existing Queue/Settings consumers. A03 supplies backend config/evidence; reuse its canonical contracts and existing authentication. Inspect actual consumers and update only affected ones.

**Expected production surface:** B-CORE deriveExecutionOwner, deriveValidationBoundary, deriveObservationCoherence, deriveRecoveryDisposition (with A02); B-DAEMON server.ts exact Resume and /api/settings/agent-instructions GET/PUT; B-UI http/query-keys, existing workspace/queue/rail/context/evidence/settings/Markdown components and WorkbenchSettingsLayout/master/detail primitives. Resolve exact project/manifest choice, dirty-navigation and all remaining Acceptance/WorkflowRail consumers at existing owners.

**Required test source:** existing workbench-presentation/core/daemon/browser tests; all D04.1 states including concurrent stale selection/command race, validation selected task, multiple blockers, unchanged stage/Acceptance/history; request-count/visible query cleanup; separate Settings destinations/selection, shared prompt and independent assignments, stale save preserving buffer, one config edit conflict, inactive selector removal/reselection, actual evidence/current/historical/legacy and auth; responsive/theme/keyboard/focus/dirty navigation; F06 model-only save, default inheritance/reset, independent shared-prompt assignments, unavailable/error/conflict states, default recovery with valid explicit execution, common/affected blockers and exact versioned historical model inspection. **Source completion:** exact controls and two independent edit surfaces implemented, existing layout and state owners preserved.

### A05 — Existing verification, integrated certification and acceptance evidence

**Depends on:** A01–A04 relevant interfaces and implemented boundaries. F01–F06 / D01–D06.

**Objective and execution:** implement the independent-case contract and existing harness extensions in the verification section. Author missing case bodies for A01–A04 and extend actual Drive registry/controller correlation for D04.2 and D02.2 proof. Allocate D05.6 matched original/enriched method qualification and exact applicability cases, and D04.1/D05.5 rendered and installed cases; complete D05.3–4a custody before claiming method quality evidence. Allocate D06's controlled protocol, concurrency/negative, Save/custody, rendered and actual installed-provider proof to the existing independent cases; bind the six current F06 identities and their exact case-local prerequisites at S0; no new benchmark or alternate gate. Execute under the integrated PLAN.

**Expected production/test surface:** B-CERT runner, inventory, report and productive harness; B-UNIT/B-BROWSER/B-FITNESS respective case owners; B-SHELL installation/package owner and B-DOC manifest/derived assets where required. **Completion:** exact final technical evidence (including D06 actual installed-provider proof) and independent human acceptance under the verification contract.

## Requirement/design traceability

| Requirement | Design | Owning steps |
|---|---|---|
| F01 | D01.1,D03.1,D04.2 | A01,A02,A04,A05 |
| F02 | D01.2,D05.4 | A01,A03,A05 |
| F03 | D02.1/1a/2,D05.4 | A03,A05 |
| F04 | D04.1,D03.1 | A02,A04,A05 |
| F05 | D05.1–7 | A01,A02,A03,A04,A05 |
| F06 | D06.1–D06.4 | A01,A02,A03,A04,A05 |

R2 owns outcomes and DESIGN owns technical proof protocols; use integrated PLAN §§2–5 for current implementation, case allocation and execution.

## Delegation and physical write-ownership register

The earlier batch register and dispatch sequence are retained in [Git history](https://github.com/pontivus-com/order/blob/fe4933cac5b464d734795e4cd167bfc1eda30c01/docs/order/work-items/work_1b6f557c-689e-4f51-9b20-7e9bbd7a3e05/implementation-plan.md#delegation-and-physical-write-ownership-register). Integrated PLAN §2 exclusively owns current scope, order and write ownership.

## Expected production and test/validation surface

Integrated PLAN §§2/5 own the current path and test allocations. Resolve any material missing F01–F06 requirement at its existing R2/DESIGN owner and coordinated integrated PLAN scope.

## Required deletions/replacements

See required replacements in A01–A04 and harness remediation in the verification contract; R2 owns exclusions and DESIGN owns preservation.

## Completion evidence

Integrated PLAN T08–T10 own source completion and executable/installed evidence. Source completion is not PASS.

## Minimum-change forecast

The minimum-change forecast is A01–A05's existing-owner extensions and DESIGN I01–I18 dispositions; apply `GW-DOC-MINIMUM-CHANGE-V1`. Material variance returns to its owner.

## Verification contract

The [integrated PLAN](../work_0f6d97bf-5c9e-4ed7-8f4c-2dd8806d4a21/uat-2026-12-01/implementation-plan.md#4-execution-cadence-and-remediation-discipline) owns exact-case execution and evidence retention; its §5 owns required proof, including the six F06 cases, D01.2 PLAN/R3 cases, D02.2/D05.6 comparisons and actual installed D06.4 proof. Earlier A05 obligations above and R2/DESIGN remain substantive; no separate execution sequence or additional gate is authorized. Preserve the substantive case-specific obligations in the [earlier verification allocation](https://github.com/pontivus-com/order/blob/fe4933cac5b464d734795e4cd167bfc1eda30c01/docs/order/work-items/work_1b6f557c-689e-4f51-9b20-7e9bbd7a3e05/implementation-plan.md#verification-contract) where not superseded by the integrated PLAN.

## Canonical order-tasks block

Intentionally absent: the integrated external delivery route is governed by the Work request and integrated PLAN, not a manufactured native signed task.
