# Order 0.6.0 — Governing UAT remediation implementation plan

**Status:** operator-directed expedited UAT remediation; dedicated package governs investigation, design and implementation preparation. Not a native signed WorkItem or a production-completion claim.
**Baseline:** release/v0.6.0, `7c686470756d35a52ea5f13ffaeaef872f63b231` (retained green PR #91 CI 46220469994).
**Mandatory governance:** the operator requires the complete functional pyramid and Order's adopted functional/data-oriented architecture, without exception. Section 8.1 governs every task and milestone; no expedited waiver of P0/P1, P4/P6 contracts, independent conformance or required verification.
**Control:** this is the single governing plan for the dedicated UAT remediation path directed by the operator on 2026-11-29. The linked functional requirements and solution design govern the remediation delta within this scope; existing canonical authority governs unaffected concerns. Resolve material design decisions in this package before dependent implementation. The original signed campaign package remains immutable historical evidence, not this remediation's execution authority. T11.1 integrates the resolved, implemented delta into the permanent canonical functional and technical design owners before final verification.

[Functional requirements](uat-remediation-requirements.md) · [Solution design](uat-remediation-solution-design.md) · [Productive coverage audit](uat-remediation-coverage-audit.md)

**Delivery:** supporting draft PR #92 → operator-designated release/v0.6.0; no public release or version increment. The linked functional, solution design and audit documents replace the corresponding sections of the original consolidated proposal; no duplicate permanent authority. T00 establishes the exact remediation baseline, scope and operator direction; T11.1 performs permanent canonical reconciliation after source realization and before final verification. No prior campaign re-entry or native lifecycle traversal is required for this remediation. The critical path follows §4.1 source dependencies and §8.1 design admission; no intermediate executable verification result is a prerequisite to admitted implementation.

## 4. Implementation task set

All task proof obligations below are authored during implementation and executed only in the final verification phase. Source completion is not a passing gate.

Tasks below are the dedicated, directly executed UAT remediation work packages, **not** a native signed order-tasks block. T00 records the operator-directed scope, exact baseline, affected owners, exclusions, acceptance criteria, verification and dependencies in this plan; implement only fully defined in-scope solutions. [Functional requirements](uat-remediation-requirements.md), [solution design](uat-remediation-solution-design.md) and [coverage audit](uat-remediation-coverage-audit.md) are the linked governing package. Execute cumulative changes in dependency order on the actual remediation branch candidate. Native same-Approval dependency/baseline restrictions remain product requirements for the workflows under test, not a requirement to run this external remediation through native Approval. Do not manufacture native tasks, R3 or T1 authorization for this work.

| Task | Depends on | Work and exit evidence |
|---|---|---|
| T00 — Dedicated remediation baseline and scope | — | Verify remote/installed source and bounded scope, exact owner/verification forecast, historical preservation, material dispositions for SD-03F/G and SD-05B/04D before dependent code. No native campaign re-entry. Record exact milestone dependencies in §4.1; independent resolved packages may proceed. |
| T01 — Header design | T00 | Record operator-approved single-row integrated schematic in SD-01 (2026-11-29). Verify pinned Astryx actual component APIs, geometry/tokens and rendered Queue/WorkItem/Settings variants, including persistent Project breadcrumb/switch, long labels, themes and degraded states. No repeat composition approval unless material divergence is needed. Exit: exact API/geometry/removal list and rendered proof. |
| T02 — Header implementation | T01 | Implement SD-01 single-row navigation and utilities in existing shell/header; Project link returns to its queue and adjacent switch selects another Project from every destination through guarded app navigation. No retarget of WorkItem/Run; preserve dirty cancel/confirm, Back/Forward/focus; remove obsolete separate context/queue return, update derived reference states and fitness/browser tests. Verify AC-01/02, including narrow essential navigation and all themes. |
| T03 — Integrated diff | T00; exact SD-08 T03 dependency disposition | Implement SD-02/02A/B and the exact SD-08 browser/core/shell interpreter ownership and dependency delta. Register exact permanent fitness in the same change, verify actual Git postimage, pending new-target absence, exact coordinates/UTF-8/newline semantics and no invalid Adopt; integrated primary diff with accessible addition/deletion roles. Test real Git parity and interrupted reconciliation; remove lossy parser and update reference atlas. |
| T04 — Workflow-wide coverage and harness foundation | T00 | T04.1 complete assertion/handler/required OC/PV case inventory (H3/H4/J2), historical failing baseline scenario source; T04.2 isolated exact-pin mechanism scenario source; T04.3 one required runner, material/env/provisioning/CI/retry and report negatives (SD-07D/E). No corrected installed success or mandatory green baseline required. |
| T05 — Order-owned authority resolution | T00; T04.1 | T05.1 material carrier disposition and exact noncontradictory selectors/version/current runtime law (SD-03F/G); T05.2 source identity/read/custody/selection/legacy encoding and runtime authority changes; T05.3 v4→v5 installer migration/rollback and operational continuity; T05.4 signed/current/historical/UI/instruction/scope consumers and focused proof. No adopter copies or fake refs. T06 precedes optional consented setup recording only if required by selected design. Actual installed positive chain T08. |
| T06 — Git identity | T00; SD-05B disposition | SD-05/05A/B canonical observation/admission, shared direct-local write/readback/compensation, guided installer and connected Settings PUT, exact expected-value/config guard, recovery and warning link; real Git author/Save and duplicates/included/invalid/partial/drift/cancel/active exclusion tests. Coordinate shared Add effects with T07. |
| T07 — Readiness and repository Add integration | T05, T06; SD-04D disposition | SD-04B/C/D structural vs productive observation, per-operation prerequisites, candidate inspection and consented absent-manifest Add, shared custody/identity effects, one Settings activation/exclusion, fresh/established behavior and targeted scheduler/command rechecks; actual effects/recovery/independent availability. |
| T08 — Productive workflow exercise | T04.1–3, T05–T07, T02/T03 | Finish installed/packaged P1–P9 and OC/PV scenario source, actual commands/roles/model requests/tools/durable state and negative effects. Execute in final verification. |
| T09 — Integration defect and analogous coverage corrections | T08 scenario source; final affected-case evidence | Close known source/coverage gaps now; correct final execution failures at their owner and rerun exact successor. Joint T08/T09 verification requires all mandatory cases green. |
| T10 — Corrected candidate/install | All source implementation and T11.1 canonical reconciliation | Final exact integrated technical verification, independent V4/V5/V6 review and canonical clean-checkout install, SOURCE_COMMIT/readiness. No intermediate CI. |
| T11 — Canonical reconciliation and final QA | T00–T09 source; T10 final proof | T11.1 reconcile canonical owners before final CI; preserve retained pins and signed history. T10/T11.1 share final technical proof/install. T11.2 sole formal QA after technical closure; correct/retest final findings. |

Critical path and source dependencies are specified in §4.1. Batch implementation with CI suppressed; author all required tests now and execute CI only in the final phase.

### 4.1 Explicit internal milestones and architecture feedback

Internal exits of existing tasks, not new top-level tasks or native execution tasks. Record evidence in existing audit/PR, not a second status registry.

| Milestone | Dependency | Exit and proof |
|---|---|---|
| T04.1 | T00 | Complete H3/H4/J2 assertion/handler bindings and historical scenario source; actual baseline/no-effect proof in final phase. |
| T04.2 | T00; T04.1 scenario definition | Implement pinned native-tool/permission/continuation/recovery/isolation scenarios; execute in final phase. |
| T04.3 | T04.1/2 source | Required runner, inventory, permanent CI/release/material/env and negative-test source; execute in final phase. |
| T05.1 | T00; T04.1 | Material carrier and exact selectors/version/current runtime law admitted; legacy continuity reviewed. |
| T05.2 | T05.1 | Current runtime authority/ref/catalog and canonical source identity/selection/custody; pure hash/selector/context tests, typecheck/architecture before persistence/consumers. |
| T05.3 | T05.2 | Genuine v4 migration/rollback/operational continuity, original hashes/memberships; database/installer and architecture feedback. |
| T05.4 | T05.2/3 | All signed/current/inspection/context/permission/scope/proposal consumers; exact source, legacy/self-host/adopter and no-mutation proofs, architecture/contract tests. |
| T06 | T00; own disposition | SD-05B shared identity and repair effect proof, independent of T05. |
| T07 | T05.4, T06 | SD-04C/D actual readiness/Add/activation and command/recovery proof. |
| T08 source and final execution | T04.1–3, T05–07, T02/T03 | Complete P1–P9 and required case source; execute in final phase. |
| T09 corrections | T08 source; final observations | Resolve known source gaps now; correct final failures and retest exact successor. |
| T10 | All implementation and T11.1 owner reconciliation | Final integrated technical and installed proof AC-01–12/10A. |
| T11.1 | T00–T09 source | Canonical reconciliation before CI; joint final T10/T11.1 technical and installed proof AC-01–13/10A. |
| T11.2 | T11.1 | Sole final independent remediation QA, findings disposition and exact-candidate retest/acceptance boundary AC-14. No formal QA at any earlier milestone. |

Source milestones proceed in the binding implementation order below. All outstanding executable evidence is deferred to final verification.

### Expected source/test surfaces (forecast, not authorized scope)

- Header: ui/src/app.tsx, ui/src/primitives/WorkbenchToolbar.tsx, WorkbenchAppShell.tsx and WorkbenchUtilityLink.tsx if required by approved composition, theme.css, browser/certification and reference atlas/manifest.
- Diff: ui/src/DocumentChangeView.tsx, ProposalReview.tsx, theme.css, shared pure interpreter in existing core owner (minimal cohesive module if required), src/daemon/stage.ts exact pending-base observation and src/shell/repository.ts independent admission/preview parity; focused pure and actual Git tests, browser/certification and derived references. SD-02B bounds changes.
- Authority/readiness/identity (T05–07): core/work-item-source.ts, governance.ts, canonical.ts, contracts.ts; shell/project.ts, setup.ts, repository.ts, runtime.ts state/byte custody as applicable, sqlite.ts v5, installer.ts and scripts/package-release.ts source catalog; daemon/authority.ts, run.ts, coordinator.ts, stage.ts, execution.ts, validation.ts, settings.ts, server.ts and shell/opencode.ts project-only projections; existing Workbench artifact/Settings/DocumentWorkspace/API/query owners. Necessary runtime current owner/version/ref/catalog changes T05.2. No blanket scope or duplicate store.
- Simulation: tests/run-required-verification.ts (proposed), designated productive suite, test inventory/report verifier, tests/opencode.test.ts, tests/daemon.test.ts, tests/installer.test.ts, tests/e2e-server.ts, tests/browser.spec.ts, tests/opencode-drive-controller.ts, tests/fixtures/opencode-drive-wrapper.sh, .github/workflows/ci.yml, .github/workflows/release.yml, pontivus-order.toml verification.test/browser and relevant canonical verification owners. TG-08/09 require actual release and governed gate correction, not just PR CI. Add real productive-path tier without altering product for fixtures. Existing tests/architecture.test.ts or certification sensor only under admitted authority and scope.
- Existing signed original DESIGN/PLAN/R3, release version/tags, unrelated workflow/Workbench functions and operator repository history are excluded from remediation. T11 updates permanent canonical owners, not historical signed artifacts in place. Do not directly mutate master or push target-project commits.

## 5. Acceptance matrix

| Criterion | Evidence required | Task |
|---|---|---|
| AC-01 | Operator-approved single-row integrated header; rendered Astryx fidelity in all required states/themes/widths | T01/T02 |
| AC-02 | Actual Project breadcrumb queue return and immediate multi-Project switch from Queue/WorkItem/Settings; no WorkItem retarget; keyboard, history, dirty cancel/confirm, focus, no hidden essential links | T02 |
| AC-03 | Primary document visible exact additions/deletions/replacements and unchanged context; structure, theme, invalid/stale safety | T03 |
| AC-04 | Authentic noncontradictory exact selector/current runtime and retained authoring closure; signed/current identity, genuine v4→v5 and historical/operational continuity, exact stale routing; no false mappings/copies, cohesive source resolution and project-only scope | T05.1–4/T08 |
| AC-05 | Actual fresh setup/Add from valid or consented absent manifest and missing identity, exact readback; invalid/legacy/conflict/stale/rollback negatives; actual corrected R1, honest established recovery | T05–T08 |
| AC-06 | Exact direct-local observation/PUT, expected-value/config guards, duplicates/included/invalid rejection, active exclusion, consent/readback/compensation/drift; real local-author commit and independent Save | T06/T07 |
| AC-07 | No false-ready classification, precise actionable diagnosis, affected-operation guards and context recheck | T07 |
| AC-08 | Actual R1/R2/DESIGN/PLAN/R3 turns, valid artifacts, conformance, promotion, real input/proposal mutation | T08/T09 |
| AC-09 | Exact signed Approval closure; real Builder/Reviewer/Remediator permissions, actual deterministic gates, candidate and Acceptance | T08/T09 |
| AC-10 | Exact OC-01–73 and J2 PV-* required set, complete assertion/handler/transition/V0–V7 binding, actual P1–P9 and positive/negative/recovery evidence; no unproved material boundary | T04.1–3/T08/T09 |
| AC-10A | Exact pinned mandatory Drive tier runs in PR, governed gates and release/retry; missing tooling, skip, filtered/partial scenario execution fails; exact candidate and scenario evidence | T04/T08/T10 |
| AC-11 | Zero unresolved material defect/decision/authority conflict, no missing required behavior or proof; all task/milestone entry/exit conditions §8.1 met; exact-candidate full applicable P0–P8 conformance, unconditional architecture/type/fitness and actual required gates, independent V4/V5/V6 review and final V7, no gap or exception accepted | T00–T10 |
| AC-12 | UAT branch and installed SOURCE_COMMIT match; actual daemon, repository, provider/model and browser readiness | T10 |
| AC-13 | Canonical reconciliation complete, no conflicting/shadow owner, exact bidirectional traceability and all §8.1 conditions re-proven on post-reconciliation candidate; affected registers derived and current | T11.1 |
| AC-14 | One final independent remediation QA phase against exact fully reconciled, technically verified installed candidate; complete FR-UAT/AC-01–13/10A QA trace, manual/exploratory and regression findings with exact observations, all material findings resolved and actual retest on current candidate; explicit human acceptance where required, no self-certification or inferred acceptance | T11.2 |

## 6. Canonical reconciliation task detail

Resolve IDs through pontivus-order.toml before edits. T00/T01/T05 resolve and admit the necessary remediation decisions in the dedicated functional requirements and solution design before dependent implementation; do not first revise the permanent canonical documents or rerun the original lifecycle. T11.1 transfers the resolved, implemented delta into its permanent canonical owners before final verification: reconcile functional requirements, technical solution design, architecture, contracts, reference/version semantics, acceptance and verification. Amend only the owning concern, preserve historical versions and signed artifacts, remove superseded contradictions and reconcile dependent evidence. T11 is the planned completion of the temporary authority transfer, not retrospective invention of intent. If runtime consumption of a new authority/version is necessary for the correction itself, implement and verify the necessary runtime material as part of that correction; T11 still owns permanent documentation consolidation.

- GW-DOC-WORKBENCH-UX-V2: breadcrumb/navigation, header requirements, integrated diff.
- GW-DOC-WORKBENCH-COMPONENT-ARCHITECTURE-V2 and GW-DOC-WORKBENCH-THEME-V1: approved header primitive/typography/alignment/geometry, diff role and theme treatment.
- GW-DOC-SYSTEMS-GOVERNANCE-PYRAMID-V1 and GW-DOC-PROJECT-GOVERNANCE-INTEGRATION: exact Order/project source-purpose, P0/default/override/applicability. GW-DOC-LIFECYCLE-CONTEXT: exact current source resolution and earliest owning return; retain authoring versions.
- GW-DOC-INSTALLATION-READINESS and GW-DOC-WORK-LIFECYCLE-V1 / GW-FR-007-GUIDED-PRODUCTIVE-BOOTSTRAP: guided setup/upgrade/Add and Git/authority repair. GW-FR-002-REPRODUCIBLE-AUTHORITY/lifecycle §3: source-aware signed material, single project execution baseline, historical and active-state continuity.
- GW-DOC-MARKDOWN-WORKBENCH-V1: repository-local identity setup/recovery and document decision boundaries.
- GW-DOC-TECHNICAL-ARCHITECTURE and GW-DOC-CANONICAL-CONTRACTS: exact source/materialization, contract/ownership/custody, historical signed closure and SD-08 loose coupling/fitness at affected existing owners. Consolidate proven changes only, not unselected carrier alternatives.
- GW-DOC-VALIDATION-STANDARD-V1: V0/V1 exact source/freshness, V2/V5 project-only scope, V7 exact gates. GW-DOC-OPENCODE-INTEGRATION-V1 and GW-FR-103-OPENCODE-INTEGRATION-CERTIFICATION-COVERAGE: project-local instruction/permission projection, permanent actual productive-path proof and CI/retry.
- GW-DOC-WORK-ITEM-DOCUMENT-SYSTEM and GW-DOC-SPECIFICATION-STANDARD: exact explicit reference resolution, R2 disposition, signed material and topology/traceability; version schema only where admitted. T11 reconciles every SD-03G runtime delta (necessary owner/ref material already T05.2); no silent retained-pin rewrite.
- Existing campaign control registers and WorkItem artifacts: reconcile affected current obligations at integration/closeout where required by their owner; retain prior signed artifacts and historical evidence. Do not require re-running the prior campaign. This temporary remediation authority is retired to provenance after reconciliation.

## 7. Completion and reporting

Use this dedicated remediation package and PR evidence; distinguish confirmed finding, unresolved investigation, implemented, verified, independently accepted. Record exact correction and tested candidate, failure reproduction, owner, criterion and proof; no fabricated closure based on CI. A new concrete failure warrants a bounded root-cause correction, not reopening unrelated work. Actual remote provider availability and live authentication remain separate from deterministic simulation.

### Final-only QA and handoff (operator direction 2026-11-29)

Formal QA of this remediation occurs only in T11.2, after T00–T10 and T11.1 are complete and all implementation, required technical verification and permanent canonical reconciliation have closed. T10 and T11.1 share one final technical verification of the reconciled candidate, not an interim QA handoff. No formal QA phase, interim UAT handoff or routine human acceptance checkpoint within T00–T10/T11.1. Technical design review, actual regression/integration tests, required architecture feedback, independent semantic/architecture/minimum-change review and V0–V7 proof remain mandatory at their existing owners; executable proof is collected only in the final verification phase, distinct from final remediation QA. Testing Order's own native QA/Acceptance commands and simulated role behavior under T08 is required product certification, not early remediation acceptance.

T11.2 entry: exact final PR/tree/commit and installed SOURCE_COMMIT match; actual daemon/Workbench and target state verified; all AC-01–13/10A and §8.1 evidence current; canonical reconciliation complete; no unresolved material decision, failure, missing case, test/environment or architecture gap. Record candidate identity, required acceptance matrix, independent review and technical verification evidence in the existing PR/audit; do not create a separate product QA subsystem.

T11.2 execution: independent QA reviewer/tester, not the implementation worker self-certifying, exercises actual installed application using representative fresh and established repositories, genuine authority and local Git setup/repair, actual compact header/navigation and exact diff/adoption, productive lifecycle from intake through real provider/role execution, validation, Acceptance and recovery. Check every FR-UAT and AC-01–13/10A against current candidate; use existing actual automated proof where sufficient and complement with manual/exploratory usability, negative, recovery and regression checks of observable behavior. Verify exact source/authority/historical identity, scope and architecture evidence, no hidden test-only workaround, no unexplained omissions. Actual remote provider/account/external-service observations are separately identified; controlled simulation is not proof of live authentication or service availability. Record exact tested candidate, test conditions/actions, expected and observed behavior, evidence, impact and disposition for each finding. A missing prerequisite or unavailable required proof blocks the affected QA obligation, never a pass.

Follow GW-DOC-VALIDATION-STANDARD-V1 §11.1 and GW-DOC-WORK-LIFECYCLE-V1 §2.4 as applicable evidence/acceptance laws, without re-entering the native lifecycle for this external remediation. If QA exposes a material defect, remain in the final QA closure phase; return the correction to its existing owning task/design, re-run affected required technical/architecture gates, reconcile affected canonical deltas, re-establish exact successor identity and install/verify it, then retest the finding and all invalidated QA evidence. No acceptance on old proof, no new routine interim QA phase, no arbitrary scope expansion or waived binding finding. Unrelated findings use normal separately governed intake. Final QA exit: every required obligation proven, all in-scope findings explicitly resolved with current evidence, independent QA disposition recorded and exact current candidate ready for continued UAT/explicit operator acceptance. Human acceptance is separate from technical verification and independent QA, and cannot be fabricated by the implementation team. Where final acceptance is required, record the operator's actual decision on the exact verified candidate at this end phase only. QA/acceptance never authorizes public release, version bump, merge or deployment by inference.

Ready for continued UAT handoff requires AC-01–14 including AC-10A, exact final installed and independently QA-verified candidate; permanent campaign/public release closure additionally obeys existing delivery authority and explicit applicable acceptance. No public release merely because CI or QA is green.


## 8. Governing task detail and verification contract (S8–S10)

The following supplements the task table with exact expected owners and proof obligations; T00 establishes the bounded dedicated remediation scope. No native executable task block is required. Material design questions must be resolved before their dependent implementation, while independent resolved tasks may proceed.

| Task | Owner/change forecast; incorrect behavior to replace | Required validation and architecture feedback |
|---|---|---|
| T00 | Dedicated remediation package and affected canonical owners; no production mutation in this preparation task. | Establish exact baseline/scope, review applicable canonical authority and identify affected concerns; record deltas in this package, without reopening prior campaign as a prerequisite. Preserve existing registers and signed material until required integration reconciliation. |
| T01/T02 | Existing app/Toolbar/AppShell/UtilityLink/theme owners; implement approved SD-01 one-row breadcrumb and guarded Project switch from all destinations, remove separate context and conditional return; reference atlas and browser/certification tests. | Approved schematic retained; pinned actual Astryx API/rendered evidence before T02, typecheck/architecture, build/browser, semantic and visual AC-01/02. |
| T03 | SD-02B/SD-08 dedicated pure markdown-proposal.ts interpreter, exact named ProposalReview dependency and DocumentChangeView type-only/result presentation; stage pending base and existing shell Git admission/preview parity; remove lossy parser and no second API/type. | Admitted exact dependency delta before code, same-change architecture sensor, exact roundtrip/offset/BOM/CRLF/EOF/metadata/empty/new/actual Git and interrupted reconciliation negatives, visual AC-03; independent cohesion and noninterference. |
| T04 | SD-07D/E test-only runner, inventory, controller/wrapper, audit, CI/release/manifest/env; replace weak assertions/static reply/optional mandatory skip. | T04.1 exact bindings/baseline, T04.2 isolated mechanism, T04.3 runner/negative proof; installed P1–P9 T08; architecture isolation. |
| T05 | SD-03F/G core canonical/contracts/governance, current owner/ref/catalog, source bytes, sqlite v5/installer and signed/current/inspection/mutation/permission consumers; replace path-only identity/read duplication. | T05.1 admitted exact selectors, T05.2 pure hash/context/architecture, T05.3 actual v4 migration/rollback/continuity, T05.4 all consumers and current/retained/adopter/self-host/history negatives AC-04. |
| T06 | SD-05B canonical Git observation, local effects, installer/setup, Settings PUT/server/API/UI warning; replace scalar last-value and ambient assumptions. | Pure admission/real Git/commit/readback/compensation/active exclusion, architecture AC-06. |
| T07 | SD-04C/D structural/productive observations, existing candidate inspection/connect/activation/manifest custody, shared T06 effect, installer and API/UI; remove false READY. | Actual Add/recovery/activation rollback, affected command/scheduler and independent operations AC-05/07. |
| T08/T09 | Actual production callers and tests mapped by audit; correct only demonstrated defects and unproved material propositions. | Integrated actual installed path across roles and V0–V7; exact case execution/role proof, failure-origin/no-effect, restart and historical identity; targeted revalidation after each batch; AC-08–10A. |
| T10 | Existing governed PR integration, installer/release verification, changelog and evidence. | Final exact-tree dependency-lock, typecheck, architecture, test, build, browser plus mandatory actual integrated tier, independent V4/V5/V6 and required final V7; exact installed source and operational proof AC-11/12. |
| T11.1/T11.2 | Canonical functional/technical owners and existing PR/audit proof; no new QA product state or subsystem. | T11.1 transfer implemented deltas before final verification, exact trace/version and owner integrity, affected campaign reconciliation and full final candidate gates/install AC-13; T11.2 final independent QA only, exact candidate findings/retest and acceptance boundary §7/AC-14. |

Existing logical gates resolved from pontivus-order.toml: dependency-lock (bun ci), typecheck (bun run tsc --noEmit), architecture (vitest tests/architecture.test.ts), test (SD-07D proposed bun tests/run-required-verification.ts invoking full Vitest and exact required case verifier; baseline raw Vitest is evidence), build (vite build), browser (Playwright). Reuse exact configured argv/cwd/timeouts and concern-required gates; T00 must union applicable concern gates and approve necessary changes to verification material/env before dependent tasks. The permanent integrated suite must be included in the appropriate existing test/browser verification contract, mandatory PR and release/retry, with pinned tooling provisioned and no skip. Do not alter a native signed gate from within the task it governs; direct remediation changes to Order's verification contract are made under the dedicated design and verified on the actual candidate. Any necessary adjustment of timeouts or test-only setup is justified with actual evidence and canonical owner, not blanket timeout inflation.

Minimum-change forecast: no new product/runtime dependency, alternative provider, new persisted lifecycle or duplicate config/identity store. Expected narrow typed configuration/readiness, ArtifactRef/source-aware canonical hashing, derived catalog, private immutable byte custody and additive SQLite v5 changes require material design disposition; no retrospective reinterpretation of historical rows. Any repository-contained Order material or setup Git effects selected after SD-03C are material external repository changes and require exact consent/custody; do not presume them necessary. If exact scope/authority/implementation choices remain unresolved, do not declare the affected work package implementation-ready; close its material design decisions first. In particular actual Astryx realization of the approved schematic and Order-owned authority applicability/versioning must be resolved in the dedicated design, not delegated to implementation workers. Record exact task scope, dependencies and readiness in this plan. Independent tasks may proceed when ready; no duplicate native readiness package.

### 8.1 Non-negotiable task admission, functional architecture conformance and completion evidence

Applies to T00–T11, every internal milestone, new or modified production code, verification implementation, migration, installer, UI and evidence-driven correction. Resolve GW-DOC-SYSTEMS-GOVERNANCE-PYRAMID-V1 (all applicable P0–P8 propositions and all Order-adopted P1-B rules), GW-TR-001-FCIS-CANONICAL-OWNERSHIP, GW-DOC-TECHNICAL-ARCHITECTURE §§5–8, GW-DOC-CANONICAL-CONTRACTS §§1–2, GW-DOC-MINIMUM-CHANGE-V1, GW-DOC-LIFECYCLE-CONTEXT, GW-DOC-SPECIFICATION-STANDARD S6–S12 and GW-DOC-VALIDATION-STANDARD-V1 through exact current manifest authority. SD-08 supplies the local implementation/evidence consequences; never duplicate normative rule definitions. Expedited administration does not waive functional paradigm, P0 integrity, strict canonical schema, module boundaries, independent review, or exact-candidate proof. This is not native WorkItem re-entry or a second readiness/fitness subsystem.

**Before any dependent mutation (top-down):** T00 and each owning preparation milestone must record the applicable requirement/decision/contract/ref versions, exact producer/consumer/semantic-use topology, allowed dependency edges, canonical schema and effect owners, authorized changed/deleted surface, necessary same-layer decomposition, material scope/exclusions, failure/recovery semantics and required tests. Trace to FR-UAT and exact SD section, then to the task and expected P8 proof. Resolve all missing or contradictory P2–P6 decisions in the owning requirements/design; zero unresolved material architecture, implementation or authority questions for the affected realization tranche (S11/S12). In particular no implied admission of SD-03F/G carrier/selectors, SD-04D/05B exact P6, or SD-08 T03 edge. A bounded investigation can run with named open questions; an unresolved material design cannot enter implementation. If evidence shows a material deviation, stop dependent work, return upstream and update the existing package; no downstream inference, schedule-pressure exception or native re-entry. Independent admitted work remains available.

**During realization:** use functional core over canonical typed data and explicit imperative shell, mandatory canonical ownership and DRY, no OOP/DTO families or permissive schemas, no generic abstractions, no effect/authority logic in UI or provider, no duplicate state/semantic representations. Every new material field or behavior covers all authorized producers, validation, persistence/materialization, consumers, recovery/terminal routing and negatives. Minimal same-layer decomposition required by actual distinct responsibilities is in-scope architectural necessity under GW-DOC-TECHNICAL-ARCHITECTURE §7; register exact dependency edges and enforce mechanically in same change. A change of semantic owner, public contract, state meaning, effect or dependency direction needs admitted design first. Do not prefer a smaller diff to a correct and complete architecture. Preserve existing sensors; extend only to enforce admitted boundaries. Do not change a native signed gate inside the task it governs.

**At every source implementation milestone exit (bottom-up):** inspect actual diff and exact candidate, scope, traceability, canonical ownership, FCIS/SoC/DRY/strict typing, module registration, failure/recovery and consumer closure; author applicable tests and compute required gate union. Do not execute intermediate CI or require its results for subsequent design-admitted source work. All outstanding executable tests, typecheck, architecture, independent semantic review and required gates must close on the final candidate before technical PASS. Source completion is not verification. Missing or failed proof is never PASS.

| Existing task/milestone | Additional required local evidence under SD-08 |
|---|---|
| T00/T01 | Exact authority and admissibility, no unresolved dependency/contract decision for the affected implementation; approved UI owner and pinned rendered evidence, not a second UI system. |
| T02/T03 | Existing shell/route/primitive ownership, guarded navigation, pure shared patch interpreter with exact admitted core/shell/UI edge and unconditional fitness; no DTO/view-model, second decision or mutation path; actual rendering and no-effect tests. |
| T04.1–3 | Every expected case and actual assertion identity, test-only scenario/runner graph, failure-origin proof and exact verification material; no production test dependency or success injection. Pre-correction known-red explicitly diagnostic. |
| T05.1–4 | Exact source/concern/version decision, canonical schema/identity and pure applicability/hash laws, independent byte-custody and SQLite effects, migration/historical/active-state proof, complete authorized consumer mapping and project-only scope. No per-consumer origin branches, shadow catalog, legacy runtime fallback or new provider knowledge. |
| T06/T07 | Exact typed commands/observations from canonical owner, pure admission vs shared local effects, single guarded Settings/installer ownership, no duplicate state/DTO or authority/provider dependency for independent local effects; actual negative/cancel/readback/recovery/noninterference. |
| T08/T09 | Actual installed full product proof, complete required identities, independent review of every defect correction and repeated affected architecture/behavior proof; no test weakening or off-scope workaround. |
| T10/T11.1 | Exact final post-reconciliation candidate, all applicable manifest and mandatory actual certification gates, independent semantic, architecture and minimum-sufficient review, complete bidirectional trace and owner/version integrity. No unresolved material failure or proof gap. |
| T11.2 | Sole final independent remediation QA after T11.1; exact installed candidate and full trace, actual findings/retest, no stale proof, explicit operator acceptance where required. §7/AC-14; no earlier formal QA. |

Evidence is recorded in existing plan/audit, actual gate output and PR review; no new production verifier, parallel registry or status model. Unavailable runtime leaves affected executable proof open, not PASS. Final closure requires AC-01–14/10A including all of these conditions, with exact final verification and no partial, conditional or best-effort architectural acceptance. Joint T10/T11.1 final technical closure and T11.2 final-only QA are required before continued UAT handoff.

## 9. Governed pre-implementation investigation (operator direction 2026-11-29)

The operator directed an expedited external UAT remediation path to achieve faster resolution. This section controls the remaining preparation within T00/T01/T03–T07; INV identifiers are evidence/work packages, not native signed tasks or a second campaign register. The dedicated requirements, solution design and coverage audit receive results directly. No original-campaign gate closure, production completion or public delivery is implied. Retain the same engineering rigor and actual verification; remove the redundant original lifecycle/campaign re-entry.

### 9.1 Expedited remediation authority and integration boundary

Operator decision, 2026-11-29: govern UAT remediation directly through this dedicated functional requirements, solution design and implementation plan instead of the ordinary WorkItem/campaign lifecycle. Investigate, resolve design choices, implement, verify and deliver the remediation candidate using this package. T11.1 transfers the resolved and implemented delta before final verification into the canonical functional and technical solution-design documents and all affected permanent owners. No original campaign re-entry, prior gate reopening, renewed T1 grant, native R1/R2/DESIGN/PLAN/R3 or native Approval is required for this external remediation. This does not change Order's product lifecycle or its authorization contracts for WorkItems executed by Order.

Retain the prior source finding as integration evidence: at `4147e90116a29b412c20005dcfce7ae4a6321e3c` the campaign blob `b2378c38cc3f08ef5cb0b63b40f6a8dcdbe049eb` retained T1 authorization and frozen input binding; PR #83/#91 were unmerged; the original 62-path scope does not contain all UAT paths. The dedicated remediation neither executes under that authorization nor expands it. The campaign-state sensor (tests/architecture.test.ts:114–310) may reject the resulting candidate under its original pre-delivery proof model. This is a concrete integration/verification compatibility issue, not a reason to suspend the dedicated investigation or resolved implementation. Establish the exact candidate/ancestry and prove the correct integration disposition under INV-08/T10/T11. If a minimal sensor or control reconciliation is genuinely required, explicitly design and authorize it as a bounded integration correction preserving original exact-scope and evidence law; do not bypass a required gate, falsify original authorization, rewrite signed history, blanket-exempt paths or claim a PASS that did not occur. Reconcile the canonical campaign records only where required at integration/closeout, retain their sensor unchanged in force and execute it against the final candidate.

Use the existing PR #92 and operator-designated UAT branch; batch work at meaningful milestones. Scope is the documented UAT defects and materially connected certification/realization deficiencies, not unrelated redesign. Resolve uncertain product intent or material architecture changes with the operator in the dedicated package; no general requirement for per-task reauthorization. Productive workflow sign-off, independent validation, and acceptance under test remain real. Public delivery/merge requires actual mandatory verification and the existing repository delivery rules.

Impact inputs retained for T11, not current-state projections: UAT-01/02 → C05/C16/C18/C19; UAT-03 → C14/C17/C19; UAT-04 → C06/C16/C17/C22 plus C07–C12 as authority consumers; UAT-05 → C04/C16/C17; TG-01–12 → C20 and affected productive owners. Do not reopen unrelated work or declare later operations defective merely because proof is missing.

### 9.2 Investigation work packages and exit criteria

| ID / existing task | Concrete investigation and evidence to retain | Design admission / final proof obligation |
|---|---|---|
| INV-01 / T05 | Enumerate every current and retained catalog pin, exact template refs, manifest mapping/dependency closure, inherited defaults and explicit project rules; classify each owning concern (kernel/default/framework specification/Order-specific product/project-owned), including mixed documents. Trace current/signed applicability, R2 owner, proposal admission/adoption, historical criterion, sign-off, scope, permission and validation consumers. Compare bounded source-aware exact historical resolution against minimal repository-native material per SD-03C/D and SD-08; evaluate coupling/blast radius rather than preserving existing code as a goal. | Admit exact semantic owners and versions; select minimum sufficient carrier/source identity, applicability and precedence, immutability, upgrade and history. Prove self-host, adopter, missing project authority, forged alias, mixed content, conflicting override, tamper and old Approval behavior. No namespace-only semantic classification. |
| INV-02 / T05–07 | Trace fresh setup, established update, Add repository, recovery, manifest creation/repair and existing custody; inspect Git local/effective author semantics, path-scoped recording, partial write, cancel/drift and active Run restrictions. Reproduce reported target configuration from exact installed source or representative absent-ref/absent-local-author repository. | Admit operation-by-condition matrix (including fresh-success versus established recovery), exact shared pure owner and effects, UI diagnostics and explicit consent/rollback; proof no false READY and no global blocker for unrelated commands. |
| INV-03 / T04 | Expand audit §B–C into every P6 command/observation, CLI/install ingress, rendered handler, automatic transition, V0–V7 and all 73 OpenCode cases. For each record exact canonical reference, producer/carrier/consumer, test+assertions, isolation, postcondition, classification, gap and minimum sufficient proof; implement baseline reproduction scenarios; execute only in final verification. | Complete factual inventory with no unexplained rows; classify behavior defect versus coverage deficiency; evidence-backed correction owner and acceptance, not speculative production work. |
| INV-04 / T04 | Review pinned OpenCode 2.2.6/Drive 2.4.1/Effect 4.0.1 interfaces and existing controller/wrapper; author isolated exact-pin mechanism scenarios under T04.2 and installed P1–P9 scenarios under T08; execute both in final verification. Record exact requests, sessions, tool outcomes, Git effects and no-effect rejection; distinguish externally simulated behavior. | Implement isolated exact-pin mechanism and deterministic failure scenarios in T04.2; installed role/lifecycle scenarios belong to T08. Unresolved material design blocks dependent implementation; unexecuted proof blocks final acceptance only. Keep test-only isolation; no alternative production route. |
| INV-05 / T04/T10 | Trace existing local, PR, signed logical, final release and retry entrypoints, verification material refs, exact target identity, package proof, scenario discovery/reporting and environment/preflight. Examine release retry of target without mandatory harness, and how known-red regressions coexist with prerequisite integration without weakening a mandatory gate. | Admit one reusable exact-pin test provisioning/execution contract, explicit required case identities and actual pass evidence, negative missing/skip/filter/incorrect-pin/old-target tests; no imposed Order-specific test dependency on adopters. Bind all required gates to the final reconciled candidate. |
| INV-06 / T01 | Implement design validation of operator-approved SD-01 single-row composition: inspect pinned Astryx public exports/docs, actual shell/API/theme, guarded project switch and history; produce rendered Queue/WorkItem/Settings, long labels, degraded readiness, responsive widths/themes. | Exact API/slots/geometry/removal list and rendered evidence; composition already approved, return to operator only on material divergence. |
| INV-07 / T03 | Source trace and local Git/decoder experiments retained in audit §F4; SD-02B resolves shared exact interpretation and actual Git postimage parity. Complete supported metadata/path quoting and complex Markdown fixtures; verify all consumers. | Actual shared pure reconstruction/independent shell admission, exact byte parity and rendering/no-effect proof; no duplicate parser. |
| INV-08 / T00/T10/T11 | Map dedicated remediation decisions and verification material to actual branch dependencies, protected prior artifacts, canonical owner/version changes, campaign-sensor compatibility and independent review. | One direct ordered remediation sequence, bounded integration correction if required and exact post-reconciliation certification identity. No native campaign re-entry; native same-Approval law remains a product-test obligation. |

SD-08 is binding across all tasks; separate independently testable ownership and effects, compose only at existing orchestration, and add focused dependency/behavior proof at affected architecture fitness. Investigation proceeds directly and in parallel within two remediation tracks: (1) UX/UI INV-06/07, independent of (2) one productive-workflow and certification investigation INV-01–05, anchored in reported UAT observations and source findings, with historical reproduction executed in final verification. Trace installation/configuration → authority/context → OpenCode invocation/tool effects → result admission/persistence → workflow progression; T05–07 correct confirmed upstream defects and T08/T09 complete scenario/correction source before final execution. INV-08 consolidates sequencing/closeout. Do not treat authority resolution as a separate distribution initiative or defer resolved independent work. Record reproducible source/experimental evidence in the existing coverage audit; amend the existing solution design with decision, rejected alternatives, exact owners and remaining blockers. Amend requirements only at their appropriate layer. An unknown result remains open; no implementation worker is delegated a material architectural decision.

### 9.3 Required planning corrections from independent review

- Order-owned authority mutation denial must cover actual R2/DESIGN proposal admission, adoption and post-application recheck, applicable direct authoring/recording, signed scope, OpenCode permission projection, checkpoint and final V2 validation, including snapshots not material to a particular Approval if that carrier is selected. Reuse one canonical applicability/immutability decision, not independent deny lists. Governed update remains a separately consented effect.
- Readiness must be per operation, not a single global READY predicate. Define exact canonical condition, owner, affected command, fresh-install obligation, recovery action and effect-time recheck; preserve independent Save/inspection/recovery. Existing project-specific intent must not be fabricated.
- T04 must distinguish investigation/probes and prerequisite verification-contract correction from final complete productive certification. A test known to fail on an unresolved baseline is factual reproduction, not a passing mandatory gate. Integrate separately authorized foundations or an atomic ordered correction/test task under the existing governance; never introduce an optional escape hatch, claim candidate bytes move between tasks, or depend on a not-yet-integrated control capability. Exact remediation integration checkpoints follow INV-08; native sign-off applies only to the product scenarios under test.
- AC-10A requires actual case identity/result comparison with required set and exact runtime/source binding; process exit, count alone and environment flag are not sufficient. Release/retry must reject a target lacking the admitted required certification proof; no changing historical tag or silently substituting another source tree.
- T11.1 reconciles canonical owners before one joint T10/T11.1 final certification/install phase; T11.2 is the sole final QA phase. No pre-reconciliation evidence is automatically current for changed material. Follow §7 for final findings, exact successor proof and acceptance.

### 9.4 Readiness exit

All INV outputs must be factual or explicitly resolved design decisions. Apply §8.1 zero-material-gap readiness and task-level architecture conformance without exception; complete source and scenario implementation, closed material design questions, approved header, completed coverage mapping, exact operation/mutation contracts, baseline and ordered task scopes, T11 canonical changes and final candidate proof obligations. Review each affected work package against the substantive completeness requirements of GW-DOC-SPECIFICATION-STANDARD-V2 S7–S10 and GW-DOC-LIFECYCLE-CONTEXT, without generating a native order-tasks block or a separate R3. Declare only the work packages whose design and dependencies are actually resolved ready for implementation.

**Resolved design dispositions and remaining task preparation (operator 2026-11-29; not implementation/acceptance status):** Use the existing task table and SD sections as the sole work definitions. Proceed with bounded implementation of resolved behavior without reopening conceptual design; remaining material choices block only their own dependent work.

| Task | Settled design to realize | Remaining source preparation / final proof |
|---|---|---|
| T01/T02 | SD-01 approved one-row integrated header, direct project switch/return, guarded navigation and one shell | Pinned Astryx component/geometry/render scenario source in T01; final execution; no repeat conceptual approval |
| T03 | SD-02/02A/B shared pure exact Markdown interpretation, independent actual Git admission and same primary review decision, no new API | Complete supported producer metadata/path/complex Markdown fixtures as bounded implementation tests; return only if a material contract issue is found |
| T06 | SD-05B exact proposed observation, repair command, shared local effect and recovery | Material narrow contract disposition and bounded implementation/effect proof; independent of T05 |
| T05 | SD-03F/G sole recommended carrier, explicit conflict/replacement law, identity, v5 and continuity | T05.1 material/selector/version admission; T05.2–4 actual implementation and genuine migration/history/self-host proof; installed positive T08 |
| T07 | SD-04C/D exact readiness, candidate observation, Add/repair/activation contract | Material narrow disposition, T05/06 effects, actual Settings/installer/scheduler verification |
| T04/T08/T09 | H3 73 OC cases; H4/J2 productive inventory; SD-07D/E exact command and ordered exits | T04.1 exact assertion/handler bindings and historical baseline scenario; T04.2 isolated pin scenarios; T04.3 runner; T08 P1–P9 source and T09 known corrections; joint final execution and PASS |
| T10/T11 | Exact final candidate and post-remediation canonical reconciliation | Actual verification/install and campaign sensor/ancestry compatibility; transfer resolved implemented propositions, verify final candidate |

No status in this table implies source code implemented, runtime experiment performed, gate passed or UAT accepted. No additional task registry or ordinary campaign re-entry.

**Current disposition:** T00–T11 cover the complete scope. §4.1/8 own execution and evidence; §9.4 is the current design readiness disposition, not a second register. F-01–F-07 addressed by SD-03G/04D/05B/07E, §4.1/6/8 and audit J. Material carrier and narrow configuration contracts still require admission; exact clause selectors/version mapping and exact executable assertion/handler bindings remain explicit design exits. Supported runtime needed for actual baseline, isolated pinned mechanism and full installed proof. Earlier isolated SQL/hash/Git experiments are not actual Order verification. No implementation or gate closure claimed. The full functional pyramid and SD-08/§8.1 apply without exception; all dependent material design questions close before source realization; outstanding executable proof closes in final verification, regardless of accelerated delivery. T11.1 consolidates resolved implemented deltas before final verification; T11.2 owns final QA. No new top-level task or native re-entry.

**Implementation-readiness assessment (2026-11-29):** The complete ordered T00–T11 plan, including T11.2 final-only QA, has sufficient work-package ownership and may be executed as a staged remediation plan, beginning with T00 and the bounded design/feasibility tasks. Under GW-DOC-SPECIFICATION-STANDARD S7–S12 and §8.1 it is not yet an unconditional implementation-ready specification for every dependent production change. Outstanding entry conditions: T01 pinned Astryx realization before T02; T00 exact T03 browser/core edge and narrow SD-05B/04D P6 dispositions before their dependent code; T04.1 complete executable assertion/handler identities and historical scenario source, T04.2 isolated pinned mechanism scenario source; execute both in final verification; T05.1 explicit material carrier and noncontradictory exact selector/version law before T05.2. T00/INV-08 must settle any material integration/sensor compatibility decision before affected code or final certification. No material design decision may be inferred; executable proof is deferred to final technical verification, not replaced by QA. Actual supported runtime execution, implementation/migration tests, integrated certification and final QA are future task evidence, not completed outcomes. T00/T01/T04.1 preparation can start immediately; other independently admitted tasks proceed after their own prerequisites. Record each decision and proof in existing owners; no redundant native readiness stage or separate QA registry. Full implementation-readiness verdict remains conditional on closure of the listed material entry conditions, not the existence of assigned tasks alone.

### T00 execution admission and baseline evidence — 2026-11-29

Operator reaffirmed direct implementation on PR #92 using the GitHub repository connection. Earlier execution instructions are superseded by the final-only cadence. No new campaign or routine approval cycle. Complete T00–T09 source implementation and T11.1 canonical reconciliation, then execute joint final T08/T09/T10/T11.1 technical proof and T11.2 QA. Preserve §4.1 source dependencies and §8.1 architecture requirements.

- Actual PR head before this amendment: `4014e912d7e2a7ed7057c3619f0fb00154dbab4c`; base and merge base `7c686470756d35a52ea5f13ffaeaef872f63b231`; compare ahead 13, behind 0; four dedicated package documents and CHANGELOG only. Baseline PR #91 run 46220469994 succeeded; no run on that PR #92 head. PR #83 and #91 remain unmerged. Package version at baseline is 0.5.0; target train 0.6.0 is not release authorization.
- Source and installation identities are distinct. Remote source verified; actual operator installation SOURCE_COMMIT/configuration not observed. Use exact checkout for controlled baseline and isolated candidate installation in final verification; do not substitute this for the operator's final installation/acceptance where required by AC-12/14.
- Adopt SD-08's exact T03 pure interpreter edge as written, with no other browser/core imports or new transport. Admit SD-05B and SD-04D narrow canonical observation/command/effect designs as written for T06/T07; their explicit consent, expected value, readback, rollback and independent-operation laws remain mandatory. Proceed with SD-03F/G sole recommended source-aware carrier direction; exact clause selectors, source identities, version/legacy law and noncontradictory closure still belong to T05.1 and must be proven before T05.2. No broad inferred override or carrier substitution.
- Applicable authority is the resolved manifest P0–P8 graph. For T01/T02 apply FR-UAT-01/02, SD-01/08, workbench UX/component/theme owners and existing guarded app navigation; for T03 apply FR-UAT-03, SD-02/02A/B/08 and exact canonical P6 proposal/byte custody; for T04 apply FR-UAT-07A/B, SD-06/07/08 and OpenCode/certification/validation/repository delivery owners; for T05 apply FR-UAT-04/05, SD-03F/G/08 and §6 exact lifecycle, contract, source, governance, validation and migration owners; for T06/T07 apply FR-UAT-04–06, SD-04C/D/05B/08 and installation-readiness, markdown-workbench, P6/config/repository owners. T08–T11 retain the union of these concerns and AC-01–14/10A. Scope is the §4 forecast narrowed by exact owning semantic/effect paths; confirm actual changed/deleted surface and dependency edges at the owning milestone before mutation. Historical signed DESIGN/PLAN/R3, original T1 scope, unrelated product behavior, release tags/version and target-project history remain excluded.
- INV-08 evidence: original campaign blob `b2378c38cc3f08ef5cb0b63b40f6a8dcdbe049eb`; original T1 62-path scope cannot authorize this remediation. Existing sensor in tests/architecture.test.ts:114–310 proves original frozen inputs, R3, ancestry and scoped drift. Preserve that proof against its actual historical candidate; any separately governed current-remediation integration proof must bind exact source, explicit admitted changes and protected artifacts without weakening the original scope or converting a known failure into a PASS. No claim that the existing sensor passes this candidate; the exact integration correction and executable proof remain required under INV-08 before affected final certification.
- Current permanent PR Verification workflow does not include release/v0.6.0 among its branch triggers. Admit that exact designated target in the existing CI owner at T04 (no arbitrary target broadening); no temporary branch-scoped scaffolding under current operator direction. Keep existing configured dependency-lock, typecheck, architecture, test, build and browser obligations; T04 owns required runner/environment/retry changes. Never infer a current pass from baseline CI.

This records the remote baseline and bounded design admissions, not an installation observation, executable proof, completed T00 exit or production completion.

### T00 / INV-08 — exact historical-candidate and remediation scope disposition

The separately operator-authorized remediation is bound to historical release integration baseline `7c686470756d35a52ea5f13ffaeaef872f63b231` (PR #91 verification run 46220469994). The existing original campaign sensor must prove the original T1 candidate against that exact historical tree, including its frozen review, authorization, R3, scope, and ancestry checks. The current candidate must contain that baseline and preserve the original campaign control, signed WorkItem materials, ledger and every other path not expressly admitted below. Neither a branch name nor the mere presence of the remediation package is authorization to change the original campaign. The separately scoped comparison includes all tracked path identities, including additions, deletions and file modes; no original exclusions are carried into the remediation scope. This is the local INV-08 integration obligation, not a native lifecycle transition. Keep normal original-campaign verification when no remediation package is present. A later material scope change requires explicit governing disposition and proof before mutation; T11 reconciles permanent owners and final proof, not historical signed bytes.

The exact candidate path envelope below covers the current admitted T00–T11 task surfaces (including retained authority versions, the existing verification owners and specified remaining migration, rendered-reference and canonical reconciliation surfaces). It is an upper bound, not approval of every existing change or a substitute for §8.1 task-level evidence. No unrelated mutation; design-admitted source work may proceed without waiting for executable verification. No current task exit is asserted here.

~~~uat-remediation-paths
.github/workflows/ci.yml
.github/workflows/release.yml
CHANGELOG.md
docs/README.md
docs/architecture/opencode-integration.md
docs/architecture/technical-architecture.md
docs/architecture/technical-architecture.v2.md
docs/architecture/workbench-theme.md
docs/architecture/workbench.md
docs/contracts/canonical-contracts.md
docs/contracts/canonical-contracts.v2.md
docs/governance/systems-governance.md
docs/order/work-items/work_0f6d97bf-5c9e-4ed7-8f4c-2dd8806d4a21/uat-remediation-coverage-audit.md
docs/order/work-items/work_0f6d97bf-5c9e-4ed7-8f4c-2dd8806d4a21/uat-remediation-requirements.md
docs/order/work-items/work_0f6d97bf-5c9e-4ed7-8f4c-2dd8806d4a21/uat-remediation-solution-design.md
docs/order/work-items/work_0f6d97bf-5c9e-4ed7-8f4c-2dd8806d4a21/uat-remediation-specification.md
docs/product/system-brief.md
docs/references/workbench-ui/reference-atlas.html
docs/references/workbench-ui/reference-manifest.json
docs/requirements/installation-readiness.md
docs/requirements/lifecycle-context.md
docs/requirements/lifecycle-context.v2.md
docs/requirements/markdown-workbench.md
docs/requirements/project-governance-integration.md
docs/requirements/specification-standard.md
docs/requirements/validation-standard.md
docs/requirements/work-item-documents.md
docs/requirements/work-lifecycle.md
docs/requirements/work-lifecycle.v1.md
docs/requirements/workbench.md
pontivus-order.toml
scripts/generate-authority-catalog.ts
scripts/package-release.ts
src/core/authority-selection.ts
src/core/canonical.ts
src/core/contracts.ts
src/core/governance.ts
src/core/lifecycle.ts
src/core/markdown-proposal.ts
src/daemon/authority.ts
src/daemon/coordinator.ts
src/daemon/execution.ts
src/daemon/run.ts
src/daemon/server.ts
src/daemon/settings.ts
src/daemon/stage.ts
src/daemon/validation.ts
src/installer.ts
src/shell/authority-bytes.ts
src/shell/authority-catalog.ts
src/shell/opencode.ts
src/shell/project.ts
src/shell/repository.ts
src/shell/runtime.ts
src/shell/setup.ts
src/shell/sqlite.ts
src/shell/work-item-source.ts
tests/architecture.test.ts
tests/browser.spec.ts
tests/certification.test.ts
tests/core.test.ts
tests/daemon.test.ts
tests/drive-scenario-contract.ts
tests/e2e-server.ts
tests/fixtures/opencode-drive-wrapper.sh
tests/installer.test.ts
tests/markdown-proposal.test.ts
tests/opencode-drive-controller.ts
tests/opencode.test.ts
tests/order-migration.test.ts
tests/packaged-candidate.ts
tests/process.test.ts
tests/productive-certification.test.ts
tests/required-case-inventory.ts
tests/required-report.test.ts
tests/required-report.ts
tests/run-drive-scenario.ts
tests/run-required-verification.ts
tests/run-stage-certification.ts
tests/shell.test.ts
tests/sqlite.test.ts
tests/workbench-presentation.test.ts
ui/src/DocumentChangeView.tsx
ui/src/DocumentWorkspace.tsx
ui/src/ProposalReview.tsx
ui/src/SettingsWorkspace.tsx
ui/src/WorkItemIdentityRow.tsx
ui/src/WorkItemWorkspace.tsx
ui/src/app.tsx
ui/src/http.ts
ui/src/primitives/WorkbenchIdentity.tsx
ui/src/primitives/WorkbenchToolbar.tsx
ui/src/theme.css
ui/src/workbench-presentation.ts
~~~

Current-owner reference closure: CI 46251619853 demonstrated that the already-created lifecycle V2 pin requires 19 stable-reference corrections in eight current documentation consumers, including `docs/README.md` and `docs/product/system-brief.md`. Admit those two exact additional paths for reference-only integration; preserve all retained V1 snapshots and signed historical artifacts. The original ALIGN/R3 reference identities are read from the exact historical candidate, not rebound to changed current owners. The live candidate remains subject to the separate full tracked-path comparison and current-owner fitness. This is a required compatibility correction for the already-present T05 carrier change, not a new product intent or advancement of T05.

T02 exact physical scope disposition: the existing redundant WorkItem queue-return is owned by `ui/src/WorkItemWorkspace.tsx`, `ui/src/WorkItemIdentityRow.tsx` and `ui/src/primitives/WorkbenchIdentity.tsx`. Admit exactly these three necessary paths to remove the obsolete navigation leaf, adapter input and primitive region together under FR-UAT-01/SD-01. The resulting identity row retains only identity and actions; the Project breadcrumb is the sole queue navigation owner. The archive-success callback remains internal application navigation, not a duplicate control. This is direct realization of approved intent, not a new product behavior, dependency or authority owner. Preserve all historical campaign artifacts; final canonical owner reconciliation remains T11.1.

T07 exact physical scope disposition: admit the existing `src/shell/work-item-source.ts` path for non-mutating structural WorkItem-root proof and safe source-root creation. The existing manifest shell consumes only that owner's root assertion; no source discovery or writer is introduced in the manifest shell. Register the exact same-layer edge in the existing architecture sensor and P4 owner. This is the necessary containment correction for SD-04C/D, not an expanded product contract.

T00 final verification requires exact baseline ancestry, original historical proof, scoped current-tree comparison and negative proof for out-of-scope change, protected historical drift and baseline substitution. Retain existing evidence; execute remaining proof only in final verification.

**Implementation order:** T00 → T01 → T02 → T03 → T04.1–3 → T05.1–4 → T06 → T07 → T08/T09 scenario/test source → T11.1 canonical reconciliation → final T08/T09 execution and T10/T11.1 technical verification → T11.2 QA. Source-complete and verified are distinct.

**Binding operator execution cadence (2026-11-30; supersedes all earlier intermediate execution instructions):** Finish all source, test, harness, runner and canonical-owner implementation before triggering any CI. No intermediate GitHub Actions, temporary diagnostic workflows, reruns or CI-dependent milestone exits. Publish implementation batches with `[skip ci]` on draft PR #92; preserve permanent required workflows and gate semantics. Source implementation proceeds in dependency order on resolved design, source inspection and authored tests; executable evidence remains pending, not PASS. Historical failure reproduction, pinned mechanism, all required integration, architecture, typecheck, browser, migration, install and negative proofs execute in the final phase. Complete canonical reconciliation before final CI. T10/T11.1 share one final exact-candidate technical verification phase, followed by T11.2 independent QA. Correct final failures and retest exact successors only in that phase. Pending execution must not block otherwise design-admitted source work; unresolved material design decisions still block their dependent code. No waiver of final acceptance, premature merge or test weakening.
