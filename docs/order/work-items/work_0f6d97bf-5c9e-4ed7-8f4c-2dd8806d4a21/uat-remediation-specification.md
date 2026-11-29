# Order 0.6.0 — UAT remediation: functional requirements, solution design and implementation plan

**Purpose:** consolidated change-specific remediation proposal; not a signed PLAN, a second permanent authority owner, an R3 disposition, or a campaign status register.
**Baseline:** release/v0.6.0 at 7c686470756d35a52ea5f13ffaeaef872f63b231; equivalent tested PR #91 merge tree 59b31839f60a2f8fce40f040c28504c7b3f9dea5; CI 46220469994.
**Intent:** fast-track the first hands-on UAT findings and all materially connected integration defects. Reconcile permanent canonical documents as a closing task. Before implementation, explicitly admit any changed P3/P4/P6 authority and exact scope; defer final editorial consolidation, not authority approval. Do not modify the original signed package retroactively.
**Delivery:** unreleased 0.6.0 train; supporting PR to operator-designated release/v0.6.0. No public release, tag, version bump or master delivery authorized here.

## 1. Findings and evidence

| Finding | Observed defect / disposition | Baseline evidence |
|---|---|---|
| UAT-01 | Settings-to-Project/Work queue navigation is not discoverable; operator requires actionable ancestor breadcrumbs. Existing conditional Work queue link is not sufficient. | ui/src/app.tsx:386–425; primitives/WorkbenchToolbar.tsx; theme.css:78–187. |
| UAT-02 | Operator rejects header as a whole: typography, alignment, hierarchy, spacing and theme/component composition. | Existing toolbar mixes custom flex/markup/Link chrome and Astryx leaves, with horizontally overflowing utility group. Earlier keyboard pass does not establish visual fitness. |
| UAT-03 | Primary proposal review omits actual red/green additions/removals; exact diff is hidden behind a disclosure. | ui/src/DocumentChangeView.tsx discards deleted text into removedBefore/removedLines, groups neutral Changed blocks; theme.css:1422–1460. tests/browser.spec.ts:7881ff checks region visibility and collapsed exact patch, not deletion content. |
| UAT-04 | Start Research fails: stage template AuthorityRef is not reachable in R1 context: GW-DOC-WORK-LIFECYCLE-V1. | src/core/work-item-source.ts:149–218 requires pinned refs; src/daemon/authority.ts:577–596 checks resolved refs; src/shell/project.ts:189ff bootstrap omits refs; src/daemon/settings.ts:150ff accepts structurally valid manifest as READY. Failure precedes provider admission. |
| UAT-05 | Documentation Git save requires repository-local user.name/user.email; installation does not actively establish attribution. | src/shell/repository.ts:769–774, 935–952; ui/src/DocumentWorkspace.tsx blocker copy. Guard itself conforms to existing authority; missing guided setup/recovery is the gap. |

Exact local target manifest, Git config and rendered viewport were not inspected; local circumstances remain to be collected. Do not attribute UAT-04 to OpenAI/OpenCode/model failure. No evidence yet establishes later workflow failures.

### Certification root cause

- tests/daemon.test.ts:318–388 maps many Order refs to a generic AGENTS.md and preconfigures Git identity; suitable mechanical fixtures, not onboarding proof.
- tests/installer.test.ts:52–76,339–378 installs a fixture with no framework refs and an already configured Git author; verifies configuration/login/serve, not actual Research.
- tests/e2e-server.ts:475ff and 907ff supplies synthetic authority and seeded lifecycle/conformance; tests/browser.spec.ts:7190ff intercepts Start Research and returns a fixture Run. Valid presentation evidence, not productive command proof.
- tests/opencode.test.ts:654–849 exercises real OpenCode 2.2.6 with Drive 2.4.1 directly via admitProductiveOpenCode/runOpenCodeTurn, proving one STAGE turn, not complete installed workflow.
- .github/workflows/ci.yml provisions exact simulation tooling; the gap is coverage/composition, not missing infrastructure. GW-FR-103-OPENCODE-INTEGRATION-CERTIFICATION-COVERAGE and GW-DOC-OPENCODE-INTEGRATION-V1 §14.4.4 already require representative productive-role proof.

## 2. Functional remediation requirements

These are proposed package-specific deltas or local consequences, to be admitted under GW-DOC-SPECIFICATION-STANDARD-V2. Existing unrelated requirements remain controlled by their canonical owners, not the previous UI.

| ID | Owner / disposition | Required outcome |
|---|---|---|
| FR-UAT-01 | DELTA GW-DOC-WORKBENCH-UX-V2 | Actual application ancestor breadcrumbs and immediately discoverable return to selected Project Work queue from Settings/WorkItem. |
| FR-UAT-02 | DELTA GW-DOC-WORKBENCH-UX-V2 | Completely reconstructed cohesive application header conforming to theme and pinned Astryx composition. |
| FR-UAT-03 | DELTA GW-DOC-WORKBENCH-UX-V2 | One document-oriented review showing exact additions/deletions/replacements in context. |
| FR-UAT-04 | DELTA GW-DOC-PROJECT-GOVERNANCE-INTEGRATION | Order supplies required framework authority, not arbitrary target-project imitation; exact reproducible identity. |
| FR-UAT-05 | DELTA GW-DOC-INSTALLATION-READINESS | Productive readiness proves mandatory framework configuration, with actionable setup and operation-specific admission. |
| FR-UAT-06 | DELTA GW-DOC-INSTALLATION-READINESS; reference GW-DOC-MARKDOWN-WORKBENCH-V1 | Guided explicit repository-local Git identity setup and Settings recovery; preserve commit guard and ordinary Markdown Save. |
| FR-UAT-07 | REFERENCE GW-FR-103-OPENCODE-INTEGRATION-CERTIFICATION-COVERAGE | Complete productive lifecycle certification through actual installed application and pinned OpenCode with deterministic model simulation. |
| FR-UAT-08 | REFERENCE GW-DOC-PUBLIC-REPOSITORY-DELIVERY | Exact corrected candidate integrated, locally installed and ready for continued UAT; not public release. |

### FR-UAT-01/02 — Navigation and header

Reconstruct the entire physical header; the rejected implementation is evidence, not preservation target. Establish a recognizable hierarchy of Order identity, selected Project context, ancestor navigation/current destination and secondary account/settings/theme utilities. Breadcrumbs represent existing destinations (Project Work queue, selected WorkItem, Settings and selected Settings section), not lifecycle-stage navigation. Ancestors are links, current destination is distinguishable, no invented Projects/Team/Workspace landing page. Preserve selected Project, browser Back/Forward, dirty/pending mutation safeguards and focus restoration. Do not conceal essential navigation inside horizontal overflow. Use a coherent header composition at wide/medium/narrow sizes; row geometry is a design decision rather than a mandatory preservation of rejected single-row layout. Keep one application shell/header owner and one lifecycle rail.

Audit actual pinned Astryx 0.7.13 component documentation for breadcrumbs/navigation, shell, layout, typography, alignment, control sizing, spacing, account/utility presentation and responsive behavior. Establish a shared visual hierarchy, baseline alignment and stable geometry. Render Queue (single/multiple Projects), WorkItem, Settings Repositories/OpenCode/Model, degraded readiness, long labels and narrow widths in Light/Dark/System. Obtain operator disposition of the rendered composition before final implementation. No incremental styling patch masquerading as reconstruction.

### FR-UAT-03 — Integrated diff

One primary document canvas displays unchanged context plus exact added content in green and removed content in red, with non-color markers/accessible semantics. Replacement displays both sides at their mutation location. Preserve reading order, exact text, headings/lists/tables/fences and newline/boundary semantics; for structurally unsafe fragment rendering use readable exact text within the same canvas. Raw unified diff may remain secondary inspection but is not necessary to determine changes. Preserve exact proposal target/base identity, Adopt/Reject serialization and existing admission. Invalid/unavailable/stale base or patch must not yield invented reconstruction or unauthorized adoption. Cover additions, deletions, replacements, start/end, multiple hunks, full section removal, new/empty documents, repeated lines, blank lines, CRLF/no trailing newline, complex Markdown and malformed/stale input. Assertions must prove actual visible added/deleted strings and semantic positive/negative treatment without opening disclosure.

### FR-UAT-04/05 — Framework authority and readiness

Order supplies its own necessary workflow/governance framework authority, and target projects supply project intent, authority, concerns and verification policy. An ordinary adopting repository must not reproduce Order product documentation, create fabricated mappings, or discover missing framework refs through Start Research errors. Resolve the complete current and retained intake/stage template refs and their dependencies, inherited defaults, explicit overrides/extensions, signed task and acceptance refs; never infer from prose. Distinguish connection, framework readiness, provider/model/account readiness, Git attribution, and WorkItem-specific admission. Derive conditions from canonical sources, not persistent parallel state. Fresh install must establish supported productive use; established upgrade/recovery stays accessible and blocks only dependent operations. Actual command rechecks remain fail-closed against drift. Resolve historical schema/Approval semantics without rewriting them. Missing, conflicting or tampered material must identify actual source and recovery path before provider invocation.

### FR-UAT-06 — Git identity

Repository-local author/committer configuration is established during guided installation and repository addition, with exact repository identity, preserve valid values, prompt for missing values, explicit operator confirmation, canonical Git write, verified readback. Optional ambient Git identity is only an explicitly confirmed suggestion, never silently adopted. No invented identities or separate store. Settings > Repositories supports direct repair and explicit edits; missing-identity warning links to that existing recovery interaction. Losing identity later blocks Git commit only, not ordinary working-tree Save or unrelated operations. Fresh setup does not hide required attribution behind a terminal command. Protect cancellation, partial write, concurrent external edits, failed install, existing values and repository identity. Do not silently rewrite .git/config or other config.

### FR-UAT-07/08 — Integration and candidate

Exercise actual installed-product commands, HTTP routes, daemon/coordinator, authority resolution, persisted Runs/events and exact pinned OpenCode. Simulate only model/external-service boundaries with existing Drive. No synthetic success responses, fixture mutation endpoints, direct inserted Run/conformance/Approval state in productive-path certification. Demonstrate the complete WorkItem lifecycle and all productive roles, failures and recovery; investigate and correct material connected defects. Preserve fast isolated tests for their narrower claims. Deliver exact corrected candidate to UAT branch and install via canonical installer; confirm SOURCE_COMMIT, readiness and real Workbench access. No public release/acceptance inference.

## 3. Solution design

### SD-01 — Header reconstruction (FR-01/02)

Owners: ui/src/app.tsx (destination state/dirty navigation), primitives/WorkbenchAppShell.tsx (one shell), primitives/WorkbenchToolbar.tsx (closed header API/composition), WorkbenchUtilityLink and theme.css. WorkbenchRail retains sole lifecycle navigation. Derive breadcrumb presentation from existing route/Project/WorkItem selection; use exact existing destination actions and link semantics, including browser history and protected navigation. No independent router, lifecycle state, feature header or arbitrary content slots. Audit supported pinned Astryx breadcrumb/layout/control APIs; use suitable foundation component if supported, otherwise documented Link/layout primitives within the same owner. Foundation props/variants/layout first, public theme tokens second, residual Order-specific CSS last; no private overrides or parallel theme. Delete superseded header-specific markup/styles. Design and approve the exact responsive composition before code. Update P3/P4 closed header contract and affected reference atlas/fitness; do not alter unrelated primary surfaces.

### SD-02 — Lossless document review (FR-03)

Reuse DocumentChangeView and canonical base Markdown + unified patch. Replace lossy ProposedLine/ProposedSegment reduction with a strictly typed, pure lossless change interpretation preserving source and target order, exact deletion text, hunk coordinates/counts, context and newline semantics; group replacements without losing data. A transient functional representation is not a persisted document model or DTO boundary. Reject nonmatching hunks, malformed ranges, overlaps and invalid patch structure; compare reconstruction to canonical target where available. Separate pure interpretation from UI/effects. Render explicit addition/deletion roles in one document canvas, using Astryx public success/error token families and Markdown or structure-safe exact text; preserve readable unchanged context. Existing ProposalReview owns query and decision/admission; no second mutation API. Audit other diff consumers, reuse the specialist rather than per-stage renderers. Keep raw patch secondary. Tests compare actual contents and theme roles, including deletion-only and malformed/stale cases.

### SD-03 — Framework provisioning decision (FR-04/05)

Critical upstream constraint: GW-DOC-CANONICAL-CONTRACTS §6/§14/§38 and GW-DOC-TECHNICAL-ARCHITECTURE require repository-contained, committed exact-baseline material; signed criterion inspection resolves the signed manifest and exact ArtifactRef. Naive external framework fallback would break these invariants.

**Proposed expedited solution, requiring explicit admission:** managed, immutable versioned framework snapshots materialized from the exact installed Order distribution into a designated repository-contained managed location, not independently authored project authority. Keep existing ArtifactRef/Approval/manifest/Git baseline model. Derive required references from the existing schema/template catalog and admitted policy, resolve exact source through installed Order manifest; no manually synchronized mandatory-ref list. Prove classification of framework concerns vs Order's own product-specific requirements before provisioning (some current documents mix these). Admit only necessary framework content with authentic versioned identity and exact bytes; do not indiscriminately import Order product architecture as adopter authority. Where the current canonical doc combines incompatible concerns, resolve the upstream boundary before implementation, not arbitrary extraction or model inference.

T05 design checkpoint must specify the exact managed location, source/version/hash/provenance, manifest entry ownership, source selection/layer precedence, framework vs project conflict rule, installation/update recording and rollback, and signed historical closure proof. Prove the source distribution contains needed exact documents, dependencies and historical pins. Reject silent overwrites, synthetic aliases to AGENTS.md, broadening reference-root permissions, runtime prose search, bypassing required refs or mutable external fallback. A valid project mapping may be retained only if it meets the admitted reference/content semantics; preserve legitimate project refs, precedence, concerns, gates, extensions/overrides. If repository-native snapshots cannot realize the framework/project separation without copying wrong semantics or violating existing authority, return a bounded P3/P4/P6 decision for a different reproducible carrier; do not implement a half-solution.

Use existing project shell/bootstrap owners. Explain exact repository additions/mappings, obtain explicit consent, and preserve unrelated bytes. Provision deterministic necessary files and validated manifest mappings. Derived provenance may record source commit, reference/version, hash/path, not a second authority registry. Reuse valid immutable snapshots; no churn on unrelated Order commits; changed semantic versions need governed transitions. Before sign-off all applicable material must be committed at target baseline. Guided, separately consented setup recording must show exact paths/author and preserve unrelated staged/unstaged content, not widen WorkItem documentation commit scope, push, reset or rewrite history. Independent explicitly authorized setup commit is retained/reported if later installation fails. Any uncommitted provisioning/config effect follows existing exact custody, recovery and drift guards. Preserve historical signed bytes, existing Approval freshness and versioned schema identities.

Trace all consumers: installed bundle/checkout, bootstrap, project validation, readiness, stage context, explicit reference closure, sign-off materialization, execution workspace, authority freshness, signed criterion inspection and historical reads. Correct only material changed propositions; do not change the signed artifact model casually.

### SD-04 — Shared productive readiness (FR-04/05/06)

Use src/shell/project.ts, src/shell/setup.ts, src/daemon/settings.ts, src/daemon/authority.ts and existing canonical contracts. Extend shared pure authority admission from existing resolver/catalog; Settings/installer use it, do not duplicate stage policy. Readiness derives structural validity and required framework completeness, with precise repository/condition diagnostics, operator recovery path and operation-specific gating. Existing project-config/readiness contracts carry necessary facts; no parallel persistence/cache or browser config authority. Fresh setup, upgrade, Settings Add/recovery share existing configuration operation. Re-observe exact roots, current config/authority before provider and commit effects. Keep historical inspection and unrelated operations available. Reconcile all applicable contract schemas, serialization and consumers atomically.

### SD-05 — Git attribution (FR-06)

Extend src/shell/repository.ts existing repositoryLocalIdentity observation and explicit local Git shell effects. Purely admit proposed name/email against observed values, verify exact repository and expected previous configuration, write only intended local values and read back. Confirm both valid fields; failure or cancellation is never success. Define partial-write compensation under exact observed custody (never overwrite external drift), integrate installer recovery without second transaction mechanism; retain and disclose unresolved recovery material. Do not store duplicate identity in Order state. Use existing setup terminal question boundary and Settings Repositories form with Astryx field semantics, explicit consent, error recovery, query refresh and document warning route. Preserve valid values and unrelated Git config. Do not silently use ambient global identity on commit path. Review daemon mutation serialization and config drift. Existing missing-identity command guard stays intact.

### SD-06 — Productive integration (FR-07)

Reuse exact OpenCode 2.2.6, Drive 2.4.1, existing test-only wrapper/controller and CI provisioning. Keep simulation out of production dependency graph. Use actual canonical installer/guided configuration and production app/daemon/API/coordinator; external download/credential/model simulation must be isolated and documented. Realistic repository has initial commit, project-specific requirements/architecture, actual verification command, root and admitted nested AGENTS.md, realistic ignored dependencies. Include missing manifest/refs and missing local identity variants; establish initial commit without retaining fake local identity for negative scenario. Never satisfy real productive certification with generic AGENTS.md aliases or preseeded lifecycle state.

**Positive integrated path:** supported fresh onboarding -> explicit Git identity and framework setup -> readiness -> actual WorkItem creation and source -> Start Research -> actual provider session/model turn -> required input and continuation -> generated proposal -> operator adopts -> actual R1 conformance -> R2 -> DESIGN -> PLAN (valid signed task structure) -> independent R3 -> exact document Git recording/Approval baseline -> explicit sign-off -> BUILDER scoped edit -> real verification -> REVIEWER read-only -> bounded REMEDIATOR repair -> actual final verification/candidate -> report finding/retest -> explicit acceptance. Script deterministic model outputs for actual event/artifact schema; no injected conformance, validation or approval. Verify durable events, actual persisted artifacts, context/hash lineage, exact session/role/permission binding, file effects, stage transitions, candidate identity and evidence. Drive simulation proves controlled process/protocol, not remote provider availability, live OAuth, model reasoning quality or arbitrary external MCP service.

**Additional scenario matrix:** Investigation/Audit terminal no-delivery; all current/retained required template refs; missing/tampered/conflicting authority; missing or invalid instruction closure; provider/account/model unavailable; invalid output with one bounded repair; required input and continuation; proposal rejection; cancellation; context drift; process loss/interruption and correct origin classification; forbidden scope/read-only edit; failed verification and bounded correction; historical Approval identity; Git identity loss/recovery; failed setup/cancellation/partial write/external drift. Reuse existing focused lower-level negative tests where their actual proposition is sufficient; integrated tier must traverse every material production boundary through its actual caller. Principal browser flows invoke real HTTP commands, not intercepted synthetic successes. Retain seeded visual tests only as presentation evidence.

### Architecture and design constraints

GW-P1-FCIS, DRY, strict typing, canonical ownership, separation of concerns, minimum sufficient change. No parallel DTO layer, persistence, provider abstraction, lifecycle, authority map, theme, config or installer mechanism. Extend existing canonical owners. If necessary, smallest justified same-layer split with architecture fitness update; no incidental refactor. Read AGENTS.md and resolve manifest-bound authorities. Respect exact signed scope/immutable verification, independent review and P6 baseline semantics. This proposal does not waive current P3/P4/P6 or signed-task limits.

## 4. Implementation task set

Tasks below are executable preparation/work-package definitions, **not** a canonical signed order-tasks block. T00 compiles exact authorized paths, acceptanceRefs, gates, concern IDs, changeSurface/exclusions and independent readiness before dependent implementation. Where cumulative changes depend on earlier candidate bytes, integrate prerequisites separately or use ordered steps of one signed task; same-Approval dependencies do not transport candidate bytes.

| Task | Depends on | Work and exit evidence |
|---|---|---|
| T00 — Authorization/baseline | — | Verify actual remote and installed source; read authoritative campaign concern/gate registers, record UAT findings and reopen affected obligations through owner before remediation; approve package deltas and necessary P3/P4/P6 changes, exact PR/scope and task compilation. Retain original signed baseline and verification. Do not infer PASS or mutate historical signed artifacts. |
| T01 — Header design | T00 | Audit pinned Astryx, create complete rendered header design across destinations/themes/widths, establish breadcrumbs, controls, alignment and typography. Operator approval of final physical composition; exact owner/API and geometry decision. |
| T02 — Header implementation | T01 | Replace toolbar and admitted API, route ancestor links through app, remove obsolete styles, maintain one shell, update derived reference states and fitness/browser tests. Prove discoverable Settings return, Project identity, dirty state, focus/history, long labels, all widths/themes and visual fidelity. |
| T03 — Integrated diff | T00 | Pure lossless patch interpretation and single primary diff surface; positive/negative theme roles; exact strings and structure assertions for required change matrix, stale/invalid base and proposal safety. Update reference atlas. |
| T04 — Integrated simulation harness | T00 | Extend pinned real OpenCode + Drive harness, realistic onboarding fixture and actual create/start commands. Reproduce baseline missing-reference failure without fake HTTP/DB; record real model invocation after correction. Verify test-only isolation. |
| T05 — Framework authority | T00; T04 baseline reproduction | Complete SD-03 design checkpoint/admission; implement approved provisioning, exact mappings, version/provenance, guided recording, conflicts/rollback, freshness and all signed consumers. Prove required template closure across lifecycle, retained versions and historical Approval. |
| T06 — Git identity | T00 | Existing Git shell admission/writes/readback, setup and Settings repair, explicit consent and guarded compensation; preserve valid values and unrelated config. Test missing/partial identity, cancel, external drift, partial write, failed install, normal Save and commit guard. May proceed alongside T05 with coordinated repository effects. |
| T07 — Readiness integration | T05, T06 | Shared derived readiness and recoverable precise diagnostics, no false fresh success, affected operation gating and pre-command recheck. Test drift after observed readiness. |
| T08 — Productive workflow exercise | T04–T07 | Execute full SD-06 scenario and material negative coverage, record real role/session/events/authority/artifact/verification evidence. Do not stop after successful R1; identify producer→carrier→consumer root causes for each actual failure. |
| T09 — Integration defect corrections | T08 | Resolve every demonstrated material failure at actual owner; focused regression and affected-path re-exercise, bounded upstream return where semantic decision needed. No speculative changes or weakened assertions. Iterate T08/T09 until complete. |
| T10 — Corrected candidate/install | T02,T03,T08,T09 | Exact candidate integrated verification and independent review, consolidated factual dispositions, governed PR to release/v0.6.0, canonical clean-checkout install, exact SOURCE_COMMIT and actual operational readiness. No public release or operator acceptance inference. |
| T11 — Permanent canonical reconciliation | T10 | Consolidate approved deltas and evaluated behavior into each canonical concern owner; remove superseded/contradictory text, reconcile versions/refs/criteria/fitness, campaign registers and archive/retire proposal as provenance. Complete before permanent campaign closure/public release; do not defer prerequisite authority approval. |

Critical path: T04/T05/T06/T07 → T08/T09 → T10. Header and diff proceed independently. Batch related work and verify material deltas; no repeated unaffected full-suite runs or extra status subsystem. Preserve mandatory final exact-candidate verification and independent review.

### Expected source/test surfaces (forecast, not authorized scope)

- Header: ui/src/app.tsx, ui/src/primitives/WorkbenchToolbar.tsx, WorkbenchAppShell.tsx and WorkbenchUtilityLink.tsx if required by approved composition, theme.css, browser/certification and reference atlas/manifest.
- Diff: ui/src/DocumentChangeView.tsx, ProposalReview.tsx only for necessary admission integration, theme.css, focused pure tests, browser/certification and derived references.
- Framework/readiness: src/core/work-item-source.ts, governance.ts and contracts.ts as required by admitted contract; src/shell/project.ts, setup.ts, repository.ts, src/installer.ts, src/daemon/settings.ts, authority.ts and actual affected signed consumers; SettingsWorkspace/DocumentWorkspace and existing API/query contract owners. Audit first; no blanket authorization to touch all listed files.
- Simulation: tests/opencode.test.ts, tests/daemon.test.ts, tests/installer.test.ts, tests/e2e-server.ts, tests/browser.spec.ts, existing Drive fixtures, .github/workflows/ci.yml and release verification as necessary. Add real productive-path tier without altering product for fixtures. Existing tests/architecture.test.ts or certification sensor only under admitted authority and scope.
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
| AC-10 | Positive/negative scenario matrix and real failure-origin/no-effect/recovery evidence; no synthetic success shortcuts | T08/T09 |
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

Ready for continued UAT requires AC-01–12, exact admitted candidate and operational installation; AC-13 is separately tracked closing work and required before permanent campaign/public release closure. Operator hands-on UAT and final acceptance remain separate. No public release merely because CI is green.
