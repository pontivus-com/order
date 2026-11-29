# Order 0.6.0 — UAT functional remediation requirements

**Status:** proposed change-specific UAT remediation delta, not signed execution authority.
**Baseline:** release/v0.6.0, `7c686470756d35a52ea5f13ffaeaef872f63b231` (retained green PR #91 CI 46220469994).
**Control:** [governing remediation plan](uat-remediation-specification.md). Original signed campaign artifacts remain immutable; affected upstream decisions must be admitted before dependent implementation. Permanent canonical reconciliation is T11.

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
| FR-UAT-07 | REFERENCE GW-FR-103-OPENCODE-INTEGRATION-CERTIFICATION-COVERAGE; DELTA certification realization | Complete productive lifecycle and command-boundary certification through actual installed application and pinned OpenCode with deterministic model simulation; detect and close analogous false-positive coverage across all workflow paths. |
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

### FR-UAT-07A — Systematic detection of false-positive coverage

The UAT-04 defect is a representative failure pattern, not an isolated Research issue. Review every externally reachable productive action, automatic coordinator transition and material observation across installation, Settings, WorkItem intake/source editing, R1/R2/DESIGN/PLAN/R3, proposal decisions, Approval, Implementation, validation, remediation, Acceptance, terminal/archival and recovery. For each, trace the production caller → transport → canonical producer/admission → carrier → consumer/effect → persisted/re-observed outcome. Identify preconfigured prerequisites, seeded authoritative state, direct fixture mutation, intercepted success, fake executables, short-circuited gates, test-only authority aliases, missing environmental prerequisites, permissive assertions, conditional skips and unproved postconditions. Distinguish valid isolated tests from unwarranted claims of end-to-end proof. Do not delete useful presentation or fault-injection tests simply because they isolate a boundary.

The [coverage audit](uat-remediation-coverage-audit.md) is the initial factual gap inventory and task input; T04 completes exhaustive command/transition-to-evidence mapping from the actual source routes, action catalog, lifecycle/validation contracts and exact CI/release invocation. A productive command is covered only if its real ingress, admission, material effects and resulting state are exercised with appropriate test isolation, or an existing equivalent actual-boundary proof is retained with exact evidence and justified dependency coverage. A negative case must demonstrate rejection origin and no unauthorized effects, not just rendered error copy. Every materially distinct path and productive role needs a positive actual-path proof; shared/adversarial permutations can reuse narrower proof only where equivalence is demonstrated. No arbitrary test-per-HTTP-route duplication or Cartesian test expansion.

Provider-facing positive/negative fixtures use real pinned OpenCode and controlled model responses wherever provider behavior is a premise. Assert observed model request, actual session/model/permissions/role, tool execution/result, event admission, persistence and corresponding UI/state. A fake OpenCode version string, generated result event, fixture DB insert or mock HTTP success cannot satisfy this proposition. Exercise workflow completion AND blocked/retry/reconciliation paths, not merely that a start action receives 201.

PR verification, governed logical verification, exact-candidate release verification and retry publication must not report this required tier as passing when simulation prerequisites are absent or the tests were skipped/filtered. Provide one reusable pinned test provisioning/execution contract and a non-optional required-tier invocation for each certification surface; fail closed on absent tools, wrong versions, zero/partial expected scenario execution or wrong source identity. Optional local narrow test runs may remain optional but are never counted as integrated evidence.

### FR-UAT-07B — Specific newly confirmed gaps

- Release workflow currently installs OpenCode but not Drive and does not require the exact-pin test: the test is declared skipped without Drive. Fix release and retry certification, not only PR CI.
- Signed manifest test/browser gates currently do not inherit Drive-root/required-tier environment settings; proof from PR CI alone does not establish governed task validation. Correct the authoritative gate execution contract, verify exact runtime environment and positive execution, and never change immutable verification material from the task it governs.
- Direct shell simulation currently supplies only a static AGENT_MESSAGE_FINAL with no actual model tool exercise. Extend controlled model behavior to actual role/session transitions and tool use.
- Browser fixture start, input, retry, task start and seeded candidate/conformance paths are presentation evidence; prove corresponding actual commands through installed application and post-restart observations.

Acceptance: T04 inventories every applicable obligation with no unexplained untested or simulated-away productive boundary; T08 executes and T09 corrects each material gap; T10 exact-candidate certification records no skipped required cases. Existing unaffected evidence may be reused with factual traceability. Future UAT findings outside this scope return through normal governed intake.

### FR-UAT-03 clarification — exact review admission

The operator must never be offered Adopt merely because base text was fetched if exact primary reconstruction failed. Maintain Reject/inspection where canonically permitted, display actionable reconstruction failure, and retain the daemon's independent exact mutation admission. This is a UI consent/admission requirement, not a new source of proposal authority. Cover new-file base absence distinctly from unavailable existing-file bytes and history inspection; do not treat null/missing as empty document by default.

### FR-UAT-04 clarification — semantic separation

Order's own technical architecture and HTTP/data contracts govern Order, not arbitrary adopter software. Required pinned documents may contain both framework rules and Order-specific implementation detail. Framework material must never satisfy an adopting project's missing product/architecture authority, masquerade as project P3 in R2 REFERENCE/DELTA dispositions or authorize editing Order-managed snapshots. Self-hosting Order is a distinct case: its real product authority remains project authority. Historical versioned snapshots are not reinterpreted. A design decision that cannot establish this separation must be resolved at T05 before code, not concealed by successful reference lookup.

