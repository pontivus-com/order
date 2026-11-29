# Order 0.6.0 — Governing UAT remediation implementation plan

**Status:** proposed change-specific UAT remediation delta, not signed execution authority.
**Baseline:** release/v0.6.0, `7c686470756d35a52ea5f13ffaeaef872f63b231` (retained green PR #91 CI 46220469994).
**Control:** this is the single change-specific governing remediation plan. Original signed campaign artifacts remain immutable; affected upstream decisions must be admitted before dependent implementation. Permanent canonical reconciliation is T11.

[Functional requirements](uat-remediation-requirements.md) · [Solution design](uat-remediation-solution-design.md) · [Productive coverage audit](uat-remediation-coverage-audit.md)

**Delivery:** supporting draft PR #92 → operator-designated release/v0.6.0; no public release or version increment. The linked functional, solution design and audit documents replace the corresponding sections of the original consolidated proposal; no duplicate permanent authority. T00 authorizes the exact upstream changes; T11 reconciles permanent canonical owners after realization. Critical path is T04/T05/T06/T07→T08/T09→T10; T01/T02 and T03 can proceed independently once authorized.

## 4. Implementation task set

Tasks below are executable preparation/work-package definitions, **not** a canonical signed order-tasks block. T00 compiles exact authorized paths, acceptanceRefs, gates, concern IDs, changeSurface/exclusions and independent readiness before dependent implementation. [Functional requirements](uat-remediation-requirements.md), [solution design](uat-remediation-solution-design.md) and [coverage audit](uat-remediation-coverage-audit.md) are the linked remediation package, not independent executable plans. Where cumulative changes depend on earlier candidate bytes, integrate prerequisites separately or use ordered steps of one signed task; same-Approval dependencies do not transport candidate bytes.

| Task | Depends on | Work and exit evidence |
|---|---|---|
| T00 — Authorization/baseline | — | Verify actual remote and installed source; read authoritative campaign concern/gate registers, record UAT findings and reopen affected obligations through owner before remediation; approve package deltas and necessary P3/P4/P6 changes, exact PR/scope and task compilation. Retain original signed baseline and verification. Do not infer PASS or mutate historical signed artifacts. |
| T01 — Header design | T00 | Audit pinned Astryx, create complete rendered header design across destinations/themes/widths, establish breadcrumbs, controls, alignment and typography. Operator approval of final physical composition; exact owner/API and geometry decision. |
| T02 — Header implementation | T01 | Replace toolbar and admitted API, route ancestor links through app, remove obsolete styles, maintain one shell, update derived reference states and fitness/browser tests. Prove discoverable Settings return, Project identity, dirty state, focus/history, long labels, all widths/themes and visual fidelity. |
| T03 — Integrated diff | T00 | Pure lossless patch interpretation and single primary diff surface; positive/negative theme roles; exact strings and structure assertions for required change matrix, stale/invalid base and proposal safety. Update reference atlas. |
| T04 — Workflow-wide coverage audit and integrated harness | T00 | Complete audit §B–C for every real command/automatic transition, all 73 provider cases, V0–V7 and all CI/release/signed-gate entrypoints; classify exact existing evidence, list gaps and regression owners. Extend real pinned OpenCode/Drive harness and realistic onboarding; reproduce baseline authority failure through actual ingress; prove required tier cannot silently skip. Test-only isolation. Exit: complete actionable coverage map and runnable baseline reproduction; no unjustified unclassified boundary. |
| T05 — Framework authority | T00; T04 baseline reproduction | Complete SD-03/03A checkpoint: exact managed path, authentic required sources, semantic origin/applicability and P3 disposition/adoption, pinned source versions, manifest/provenance, setup custody, all signed consumers. Implement approved provisioning; T06 identity required before separately consented setup commit. Prove all template pins, representative adopter and self-host, historical Approval, no fabricated project authority. If source pin/contract ambiguity remains, return upstream before code. |
| T06 — Git identity | T00 | Existing Git shell admission/writes/readback, setup and Settings repair, explicit consent and guarded compensation; preserve valid values and unrelated config. Test missing/partial identity, cancel, external drift, partial write, failed install, normal Save and commit guard. May proceed alongside T05 with coordinated repository effects. |
| T07 — Readiness integration | T05, T06 | Shared derived readiness and recoverable precise diagnostics, no false fresh success, affected operation gating and pre-command recheck. Test drift after observed readiness. |
| T08 — Productive workflow exercise | T04–T07; T03 for diff review proof | Execute SD-06/07 and full T04 coverage map, real installed/packaged app and actual command callers, actual roles, actual model requests/tools, durable effects and negative assertions. Prove no required case skipped and same mandatory tier on PR/release/governed gates. Do not stop at successful R1. Record factual producer→carrier→consumer failures. |
| T09 — Integration defect and analogous coverage corrections | T08 | Resolve every demonstrated material failure at actual owner and every insufficient proof in T04 inventory; distinguish behavior defect from test-evidence gap. Focused regression, affected-path re-exercise and bounded upstream return as necessary. No synthetic shortcuts, weakened assertions or speculative changes. Iterate T08/T09 until all material obligations dispositioned and required integrated tier passes. |
| T10 — Corrected candidate/install | T02,T03,T08,T09 | Exact candidate integrated verification and independent review, consolidated factual dispositions, governed PR to release/v0.6.0, canonical clean-checkout install, exact SOURCE_COMMIT and actual operational readiness. No public release or operator acceptance inference. |
| T11 — Permanent canonical reconciliation | T10 | Consolidate approved deltas and evaluated behavior into each canonical concern owner; remove superseded/contradictory text, reconcile versions/refs/criteria/fitness, campaign registers and archive/retire proposal as provenance. Complete before permanent campaign closure/public release; do not defer prerequisite authority approval. |

Critical path: T04/T05/T06/T07 → T08/T09 → T10. Header and diff proceed independently. Batch related work and verify material deltas; no repeated unaffected full-suite runs or extra status subsystem. Preserve mandatory final exact-candidate verification and independent review.

### Expected source/test surfaces (forecast, not authorized scope)

- Header: ui/src/app.tsx, ui/src/primitives/WorkbenchToolbar.tsx, WorkbenchAppShell.tsx and WorkbenchUtilityLink.tsx if required by approved composition, theme.css, browser/certification and reference atlas/manifest.
- Diff: ui/src/DocumentChangeView.tsx, ProposalReview.tsx only for necessary admission integration, theme.css, focused pure tests, browser/certification and derived references.
- Framework/readiness: src/core/work-item-source.ts, governance.ts and contracts.ts as required by admitted contract; src/shell/project.ts, setup.ts, repository.ts, src/installer.ts, src/daemon/settings.ts, authority.ts and actual affected signed consumers; SettingsWorkspace/DocumentWorkspace and existing API/query contract owners. Audit first; no blanket authorization to touch all listed files.
- Simulation: tests/opencode.test.ts, tests/daemon.test.ts, tests/installer.test.ts, tests/e2e-server.ts, tests/browser.spec.ts, tests/opencode-drive-controller.ts, tests/fixtures/opencode-drive-wrapper.sh, .github/workflows/ci.yml, .github/workflows/release.yml, pontivus-order.toml verification.test/browser and relevant canonical verification owners. TG-08/09 require actual release and governed gate correction, not just PR CI. Add real productive-path tier without altering product for fixtures. Existing tests/architecture.test.ts or certification sensor only under admitted authority and scope.
- Existing signed original DESIGN/PLAN/R3, release version/tags, unrelated workflow/Workbench functions and operator repository history are excluded absent separately approved upstream change. Do not directly mutate master or push target-project commits.

## 5. Acceptance matrix

| Criterion | Evidence required | Task |
|---|---|---|
| AC-01 | Approved rendered complete header; exact actual fidelity in all required states/themes/widths | T01/T02 |
| AC-02 | Actual ancestor/Settings return navigation, selected Project, keyboard, history, dirty protection, no hidden essential links | T02 |
| AC-03 | Primary document visible exact additions/deletions/replacements and unchanged context; structure, theme, invalid/stale safety | T03 |
| AC-04 | Complete framework closure using authentic required sources; no fabricated mappings; exact signed historical and current identity | T05 |
| AC-05 | Fresh installer/repository addition from realistic incomplete target becomes ready and starts R1; failed setup/recovery honest | T05–T08 |
| AC-06 | Guided local Git identity setup/readback, valid value preservation, repair, partial-write/cancel/drift proof; ordinary Save unaffected | T06/T07 |
| AC-07 | No false-ready classification, precise actionable diagnosis, affected-operation guards and context recheck | T07 |
| AC-08 | Actual R1/R2/DESIGN/PLAN/R3 turns, valid artifacts, conformance, promotion, real input/proposal mutation | T08/T09 |
| AC-09 | Exact signed Approval closure; real Builder/Reviewer/Remediator permissions, actual deterministic gates, candidate and Acceptance | T08/T09 |
| AC-10 | Exhaustive production command/transition and 73-case/provider/V0–V7 mapping with actual positive/negative/recovery evidence; no unexplained bypassed or unproved material boundary | T04/T08/T09 |
| AC-10A | Exact pinned mandatory Drive tier runs in PR, governed gates and release/retry; missing tooling, skip, filtered/partial scenario execution fails; exact candidate and scenario evidence | T04/T08/T10 |
| AC-11 | No outstanding material defect; required exact-candidate mechanical fitness, integrated evidence and independent review | T10 |
| AC-12 | UAT branch and installed SOURCE_COMMIT match; actual daemon, repository, provider/model and browser readiness | T10 |
| AC-13 | Canonical reconciliation complete, no shadow normative owner; registers derived and current | T11 |

## 6. Canonical reconciliation task detail

Resolve IDs through pontivus-order.toml before edits. Amend only owning concern, preserve version semantics, remove contradictions and reconcile downstream refs/test evidence. T00/T01/T05 must admit prerequisite normative changes before implementation; T11 consolidates final text and proven realization, not retroactive authorization.

- GW-DOC-WORKBENCH-UX-V2: breadcrumb/navigation, header requirements, integrated diff.
- GW-DOC-WORKBENCH-COMPONENT-ARCHITECTURE-V2 and GW-DOC-WORKBENCH-THEME-V1: approved header primitive/typography/alignment/geometry, diff role and theme treatment.
- GW-DOC-PROJECT-GOVERNANCE-INTEGRATION and GW-DOC-LIFECYCLE-CONTEXT: authentic framework/project authority, context and precedence, complete applicability.
- GW-DOC-INSTALLATION-READINESS and GW-DOC-WORK-LIFECYCLE-V1 / GW-FR-007-GUIDED-PRODUCTIVE-BOOTSTRAP: guided setup/upgrade, framework and Git readiness, explicit repair.
- GW-DOC-MARKDOWN-WORKBENCH-V1: repository-local identity setup/recovery and document decision boundaries.
- GW-DOC-TECHNICAL-ARCHITECTURE and GW-DOC-CANONICAL-CONTRACTS: exact source/materialization, contract/ownership/custody and historical signed closure.
- GW-DOC-OPENCODE-INTEGRATION-V1 and GW-FR-103-OPENCODE-INTEGRATION-CERTIFICATION-COVERAGE: permanent actual productive-path proof, existing validation/certification owners and CI.
- GW-DOC-WORK-ITEM-DOCUMENT-SYSTEM and specification standard only where admitted schema/template semantics require change; no silent reinterpretation of retained pins.
- Existing campaign control registers and WorkItem artifacts: factual findings, reopened obligations, exact authorization, final disposition. This document is retired to provenance after reconciliation.

## 7. Completion and reporting

Use existing campaign/WorkItem and PR evidence; distinguish confirmed finding, unresolved investigation, implemented, verified, independently accepted. Record exact correction and tested candidate, failure reproduction, owner, criterion and proof; no fabricated closure based on CI. A new concrete failure warrants a bounded root-cause correction, not reopening unrelated work. Actual remote provider availability and live authentication remain separate from deterministic simulation.

Ready for continued UAT requires AC-01–12 including AC-10A, exact admitted candidate and operational installation; AC-13 is separately tracked closing work and required before permanent campaign/public release closure. Operator hands-on UAT and final acceptance remain separate. No public release merely because CI is green.


## 8. Governing task detail and verification contract (S8–S10)

The following supplements the task table with exact expected owners and proof obligations; T00 resolves final hard signed scope. No executable task block is fabricated while material design/authorization is still open.

| Task | Owner/change forecast; incorrect behavior to replace | Required validation and architecture feedback |
|---|---|---|
| T00 | Existing campaign register and upstream P3/P4/P6 owners; no production mutation. | Read authoritative registers, establish exact baseline/affected concerns, reopen affected obligations, approve delta and exact task compilation; run campaign-state sensor after mutation. |
| T01/T02 | Existing app/Toolbar/AppShell/UtilityLink/theme owners; replace rejected physical composition, conditional navigation hidden in utility overflow, obsolete CSS/closed API where approved; reference atlas and browser/certification tests. | Pinned Astryx design evidence and operator approval before T02; typecheck/architecture after API/owner changes; build/browser, semantic and visual proof AC-01/02. |
| T03 | DocumentChangeView pure interpreter and ProposalReview shared result/decision; remove lossy deletion counters, neutral-only regions and invalid reconstruction Adopt eligibility. | Exact base/target/patch roundtrip tests, malformed hunk/EOF/metadata cases, actual adoption/rejection/no-effect and visual tests AC-03; typecheck/architecture before presentation integration. |
| T04 | Existing Drive controller/wrapper, tests/opencode, daemon, installer, e2e/browser, coverage audit; CI/release and canonical gate env. Replace single static response as integrated proof, optional required-tier skip and synthetic success claims. | Baseline reproduction, exact pinned simulation compatibility, missing-prerequisite/skip negative checks, production-route inventory and evidence classification; architecture isolation and locked toolchain. |
| T05 | Existing project/setup/governance/authority/stage/manifest and signed consumers; managed framework material, authentic provenance and exact refs; approved P3/P4/P6 semantic delta. Delete assumption adopter supplies all Order mandatory refs; no arbitrary aliases. | Architecture/contract feedback before shell integration; current/retained pin closure, actual adopter and Order self-host, mixed authority negative, historical baseline/freshness/criteria and custody/commit scope proofs AC-04. |
| T06 | Existing repository Git shell, setup/installer, daemon Settings/API and Repositories UI, DocumentWorkspace warning route; extend current local identity owner, not new store. | Pure admission, Git effect/rollback/readback, real installer/Settings tests, local identity loss/recovery and unchanged Save; architecture checkpoint before integrating new setup effects AC-06. |
| T07 | Existing project readiness owner in Settings/setup/authority plus canonical schemas/UI observations; replace structurally-valid=productively-ready assumption. | Shared resolver and precise typed blockers; real fresh/upgrade/recovery, affected-operation admission and drift tests; typecheck/architecture/contract checks AC-05/07. |
| T08/T09 | Actual production callers and tests mapped by audit; correct only demonstrated defects and unproved material propositions. | Integrated actual installed path across roles and V0–V7; exact case execution/role proof, failure-origin/no-effect, restart and historical identity; targeted revalidation after each batch; AC-08–10A. |
| T10 | Existing governed PR integration, installer/release verification, changelog and evidence. | Final exact-tree dependency-lock, typecheck, architecture, test, build, browser plus mandatory actual integrated tier, independent V4/V5/V6 and required final V7; exact installed source and operational proof AC-11/12. |
| T11 | Canonical document owners and campaign register; retire remediation delta to provenance. | Review traceability, semantic versioning, no competing normative owner, affected gates/register sensor and exact candidate freshness. AC-13 before public release. |

Existing logical gates resolved from pontivus-order.toml: dependency-lock (bun ci), typecheck (bun run tsc --noEmit), architecture (vitest tests/architecture.test.ts), test (vitest full), build (vite build), browser (Playwright). Reuse exact configured argv/cwd/timeouts and concern-required gates; T00 must union applicable concern gates and approve necessary changes to verification material/env before dependent tasks. The permanent integrated suite must be included in the appropriate existing test/browser verification contract, mandatory PR and release/retry, with pinned tooling provisioned and no skip. Do not append a gate ad hoc after sign-off. Any necessary adjustment of timeouts or test-only setup is justified with actual evidence and canonical owner, not blanket timeout inflation.

Minimum-change forecast: no new product/runtime dependency, alternative provider, new persisted lifecycle or duplicate config/identity store. Expected narrow typed readiness/configuration API and manifest/provenance/authority applicability changes are subject to explicit P6 approval; no retrospective reinterpretation of historical rows. Managed framework bytes and setup Git effects are material external repository changes and require exact consent/custody. If exact scope/authority/implementation choices remain unresolved, do not call this package signed or implementation-ready; close T00/T01/T05 decisions first. In particular final Astryx composition and framework applicability/versioning admission must be resolved at design stage, not left to implementation worker. Record final authorized task scope and independent readiness in existing governed artifacts, not in a duplicate task representation here.

