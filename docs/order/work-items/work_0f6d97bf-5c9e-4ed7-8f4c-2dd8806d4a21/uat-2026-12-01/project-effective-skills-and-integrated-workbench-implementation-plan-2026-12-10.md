# Order 0.6.0 — Project-effective workflow skills and integrated Workbench implementation plan

**Date:** 2026-12-10  
**Disposition:** Implementation-ready, operator-authorized UAT remediation; not a UAT PASS or release certificate.  
**Delivery:** Existing `release/v0.6.0» branch and existing PR #96 only. No release tag, master update, version bump, automatic project-manifest rewrite or automatic modification of a live user installation.  
**Scope:** Two new UAT blockers reported by the operator: (S) shipped/persisted workflow-skill applicability to real configured Projects, including Projects without any manifest concerns; (W) document-first Workbench spatial/interaction redesign integrating the next workflow action into its exact rail cell and removing duplicate persistent chrome.  
**Relation to predecessor work:** Extends the December 1 UAT WorkItem and the December 9 closure plan with a separately authorized product/UX and configuration correction. It does **not** retroactively redefine the December 9 plan's restricted scope, certify its open tests, or rewrite historical evidence.

## 1. Authority and non-negotiable outcome

The implementation is **authority-driven, not preservation-of-current-code-driven**. These operator decisions are the target behavior; existing CSS, component arrangements, tests and saved configurations are defect/reuse evidence, not desired-state authority. The first implementation wave amends existing canonical owners before changing production.

Resolve the current authority graph through root `pontivus-order.toml» and `AGENTS.md». Exact governing owners:

- P1: `GW-DOC-SYSTEMS-GOVERNANCE-PYRAMID-V1» and `GW-DOC-PROJECT-GOVERNANCE-INTEGRATION-V1» (project defaults, applicability, ownership).
- P3: `GW-DOC-WORKBENCH-UX-V2» (workflow interaction, status, information hierarchy, responsive behavior), and `GW-DOC-INSTALLATION-READINESS-V1» for productive settings/readiness consequences.
- P4: `GW-DOC-WORKBENCH-COMPONENT-ARCHITECTURE-V2», `GW-DOC-WORKBENCH-THEME-V1», `GW-DOC-TECHNICAL-ARCHITECTURE-V3» (especially engineering concerns and Settings), and `GW-DOC-OPENCODE-INTEGRATION-V1» (effective instruction admission).
- P6: `GW-DOC-CANONICAL-CONTRACTS-V3» for any change to the existing strict instruction-selector shape or retained instruction evidence.
- Delivery: `GW-DOC-PUBLIC-REPOSITORY-DELIVERY-V2», single `release/v0.6.0» campaign branch, one PR, normal checks.

**S — Product outcome.** Every supported, configured READY project receives the workflow's genuinely universal role/stage method by default, without pretending it is the internal `order» project or requiring an invented concern classification. Optional project-specific skill selection works with or without manifest concerns; optional concern-specific selection requires a real exact manifest concern. Saved installations are auditable and explicitly remediable; historical Runs retain their original immutable instruction selection.

**W — Product outcome.** For a selected WorkItem, exactly **two persistent horizontal chrome rows** precede the principal material: (1) one consolidated application + WorkItem toolbar, and (2) one compact ten-stage workflow visualizer. The visualizer itself carries stage orientation, current status and the next eligible workflow command in the appropriate stage cell. It never gains an adjacent Start/Retry/Resume banner, separate process status line, generic step title or standalone Git-state row. Document content is the primary visual target.

**Scope limits.** Do not redesign the lifecycle, source/Git custody, human approval, review, recovery, installed-provider authority, model assignment or project taxonomy. Do not invent DTOs, second workflow stores, a generic orchestration layer, project registry or adapter compatibility facade. Do not make a stage reachable merely by showing an actionable button. Source-backed user content and saved local configuration must not be overwritten to conceal defects.

## 2. Confirmed evidence and boundaries

| Evidence (inspection of 0.6.0 tree) | Implication |
| --- | --- |
| Packaged `resources/agent-instructions.json» contains **22 assignments**, **231 conditional bindings** all scoped to `projectId: "order"», and **41 existing required skill placements**. | The shipped method corpus is specialized to Order's own repository; there is no valid assumption that all conditionals apply to an adopting project. |
| `src/core/agent-instructions.ts» `resolveInstructionMethod» matches a conditional only when both project and concern match. | For `pontivus-awb» with no concerns, these packaged conditionals do not match; required skills remain available. |
| Connected project `pontivus-awb» has a repository manifest bootstrap with `projectId = "pontivus-awb"» and no `[concerns.*]» in the inspected master revision. | No concern choices are expected until the project declares them. The UI must not manufacture concern IDs. This observation is not proof of the user's live installed configuration. |
| `ui/src/WorkflowsSettings.tsx» reads configured READY repositories/projects/manifest concerns, and labels retained nonmatching bindings inactive. | New project/concern selection is filtered correctly, but there is no first-class project-only conditional and the effective result is insufficiently clear. |
| `src/shell/agent-instructions-config.ts» prefers persisted local instruction bytes to newly shipped defaults. | Updating the packaged JSON alone cannot repair existing saved installations. |
| `ui/src/WorkItemWorkspace.tsx» currently composes a separate identity row and `WorkbenchAttention» generic Start banner; `WorkbenchRail» renders number, label and status in separate tracks; `DocumentWorkspace» adds another Work request heading/Git status/action. | Duplicate component ownership drives the excessive first-content position, not merely large padding. |
| Screenshot supplied by operator, 1914 × 946 px, WorkItem "Another uat". | Visual defect reproduction/reference only, not a new authority or a substitute for browser measurements. |

The current implementation's non-mutating rail-selection rule, three-row stable chrome, and separate identity bar directly conflict with the newly authorized user interaction. Amend the precise P3/P4 owners; do **not** add a contradictory addendum or attempt a CSS-only workaround.

## 3. S — Skill applicability decision and implementation tasks

### S0. Semantic decisions (binding for this tranche)

1. An instruction assignment is still selected by the **existing** `kind / stage / role / qa» key. Each assignment has one prompt, a set of **required skills** (globally effective for that key), and optional **conditional skills**.
2. Required means genuinely applicable regardless of project ID and concerns. It does not mean "every packaged specialized skill becomes required."
3. Conditional skill selectors have exactly two admitted modes:
   - **Project-scoped:** existing skill ID plus an exact configured READY `projectId», with no `concernId»; matches that Project regardless of the WorkItem's concern set.
   - **Concern-scoped:** existing skill ID plus an exact configured READY `projectId» **and** concern ID present in that Project's validated manifest; matches only when the canonical resolved WorkItem/task concern set includes that ID.
4. A Project with an empty `concerns» map remains valid. Its project selector is populated, and its concern-specific selector explains that no concerns are defined. It can still use globally required and project-scoped methods.
5. No implicit project wildcards, invented global Project, fallback to `order», name-similarity matching, automatic concern creation, or silent re-scoping. An inactive exact reference is visible as inactive and never applied.
6. Each new Run binds the **resolved** exact methods/model/prompts/skill content and selection reason at admission; preexisting Run bindings are immutable. Changes to settings affect only subsequent admissions under existing lifecycle law.

### S1. Authoritative specification alignment

**Edit existing owners:** project governance integration §11, technical architecture §10 and Settings concern, installation/readiness where relevant, OpenCode integration effective-instruction contract, and P6 canonical contracts for the exact selector union. Explicitly distinguish project-level conditionality from project concern IDs. Preserve authority/context resolution and project-manifest grammar: `concerns» remains optional. Update dependency references, acceptance semantics and tests at their existing owner; no shadow specification.

**Exit:** All owners agree that a configured Project without concerns can obtain useful globally required/project-scoped workflow methodology, while only actual manifest concerns authorize concern-scoped bindings.

### S2. Strict canonical selector shape and pure method resolution

**Owners:** `src/core/contracts.ts», `src/core/agent-instructions.ts», `src/shell/agent-instructions-config.ts» only for the necessary strict-format validation.

- Extend the **existing** `InstructionConditionalSchema» with a strict two-variant union: existing `{ skillId, projectId, concernId }» and project-only `{ skillId, projectId }». Reuse existing canonical IDs/types; do not add optional null/sentinel concern values, DTOs or parallel contracts. Preserve existing v2 saved JSON and old exact hashes as valid historical inputs.
- Extend pure `resolveInstructionMethod» filtering: required first; project-only by exact project; concern-scoped by exact project and resolved concerns; deduplicate by skill ID and keep deterministic selection precedence/order. Retain existing binding evidence validity and canonical hashes.
- Extend exact-reference equality, integrity, duplicate detection and stable sorting to discriminate project-scoped from concern-scoped entries. Do not turn the absent concern into a literal empty string in persisted data.

**Exit:** Pure tests prove matching/nonmatching, all four WorkItem kinds, stage/role/QA variants, no-concern Project, stable order, duplicate handling, old-config parsing and exact retained method digests.

### S3. Reconstruct shipped default assignments from actual intended applicability

**Owner:** `resources/agent-instructions.json» and its existing catalog/packaging tests.

- Review the 22 assignments and 231 existing Order-specific conditionals **individually by skill identity and workflow role**. Classify each as (a) universally applicable required methodology; (b) project-only specialization, explicit to an actual Project; (c) concern specialization valid only for the intended Project and manifest; or (d) deliberately inactive retained/reference-only. Record the classification and reason in this WorkItem's implementation evidence, not in a second normative defaults specification.
- Rebuild the existing assignment fields to give every admitted stage/role a meaningful universal baseline. Preserve prompt/assignment IDs and reviewed catalog provenance. Retain genuinely Order-specific concern bindings as Order-specific; no mass copy to `pontivus-awb». Avoid applying UX, backend, infrastructure or destructive-testing specialization indiscriminately to unrelated tasks.
- Prove all 22 assignments against (a) the `order» project and its real concerns, (b) a READY non-Order project with zero declared concerns, and (c) a READY non-Order project with an explicit concern. Assert the exact effective skill IDs, not merely the count.

**Exit:** Fresh install methods are substantive and correct for non-Order projects; the original specialized Order behavior is preserved where genuinely applicable.

### S4. Existing saved installations: explicit, safe adoption

**Owners:** existing Settings/configuration shell and daemon ownership; `src/shell/agent-instructions-config.ts», `src/daemon/settings.ts» and existing save/expected-hash API.

- The saved document remains the source of current effective settings until the operator acts. On load, compare the saved assignment/reference set with the new packaged recommended baseline **without changing bytes**.
- Expose reviewable, precise **"Apply recommended workflow-skill defaults"** reconciliation for the affected assignments. Preview before/after required and conditional selections for the selected configured Projects, distinguish locally edited vs shipped-origin entries, and preserve locally authored skills/prompt text, manually edited assignments, user model selections and other unaffected settings.
- Confirm an explicit whole-document expected-SHA save through the existing serialized settings mutation owner. A stale/conflicting save refuses with retained draft; no implicit overwrite, automatic rewriting of Project manifests, or migration of past Run evidence. Repeated accepted reconciliation is idempotent.
- The existing on-disk configuration must remain recoverable if confirmation, validation or activation fails. A disconnected Project's old reference remains identifiable and inactive, not silently moved.

**Exit:** An upgraded installation can explicitly adopt effective new defaults without losing local customizations; cancellation, conflict, rollback and replay proofs pass.

### S5. Workflows Settings: meaningful Project/Concern editing and effective preview

**Owners:** `ui/src/WorkflowsSettings.tsx», relevant existing settings form primitives, existing query/HTTP owner.

- Keep the Project picker sourced solely from the configured READY repository/Project projection, with exact IDs. A Project-only conditional requires **no Concern selector**; a user explicitly chooses "Project" or "Project + concern" applicability. Only the latter exposes manifest-backed Concern options.
- When the selected Project has no declared concerns, display **"This project's manifest defines no concerns; project-scoped skills remain available."** Do not show an empty selectable concern list that implies the user should select one, nor a fabricated vocabulary.
- Show the selected assignment's **effective** globally required, project-only and concern-specific skills against a selected connected Project; mark retained inactive references and their exact cause. Separate packaged recommendations from effective saved settings, so a user does not mistake shipped `order» rows for active skills in `pontivus-awb».
- Review/edit/remove still operates on the exact reference and existing whole-document expected-hash boundary. A selector change never silently retargets another Project or clears unrelated saved rows.

**Exit:** Browser test opens Workflows with a READY `pontivus-awb» manifest containing no concerns, selects that real Project, adds/applies a project-scoped skill, proves persisted effective binding, and verifies concern-scoped creation is unavailable without a valid concern.

### S6. Productive and integration verification

**Owners:** `tests/agent-instructions.test.ts», `tests/daemon-settings.test.ts»/existing scenario owner, `tests/workbench-browser.test.ts», and actual installed-provider certification where affected.

- Start a newly admitted ordinary STAGE Run on a READY non-Order Project with no concerns; inspect retained instruction binding and provider-facing method text. Prove exact expected required/project-only skills and absence of unrelated Order-specific skills.
- Add a real Project concern and WorkItem classification; prove concern-scoped skill applies only to the matching classified WorkItem and never to an unclassified one. Prove exact project and source isolation for two concurrently configured repositories.
- Test an upgraded saved configuration: preview, explicit adoption, hash conflict, restart persistence, unchanged pre-admission Run bindings, no auto migration. Test missing/removed/disconnected Project and missing concern displays.
- Exercise actual daemon/HTTP Settings command handling; mocked browser-only selectors are supplementary evidence, not an end-to-end substitute.

**Exit:** No effective methodology is inadvertently absent because the Project is not `order» or has no concerns; optional specializations remain correctly selective.

## 4. W — One-toolbar, actionable-rail, document-first design

### W0. Non-negotiable composition

For any selected WorkItem on desktop:

~~~text
ROW 1  Order > exact Project > exact WorkItem title [edit-in-place] | Context Archive | OpenCode Settings Theme
ROW 2  Ten canonical workflow step cells; reach + status + exact eligible stage action within its cell
PRIMARY MATERIAL immediately below, starting with meaningful document/dialogue content
~~~

- **No additional persistent identity row.**
- **No generic "is ready for your action" banner, separate Start Research button, workflow status row or empty reserved attention area.**
- **No duplicate "Work request" heading, duplicate WorkItem title, "Canonical human-authored work definition" filler or independent Edit row above the source body.**
- **No persistent "Saved to project, not Git" indicator/row.** Transient save/result feedback uses the existing notification/toast surface; authoring controls expose Git status and exact "Save documentation to Git" action in their relevant compact contextual toolbar/menu. Blocking conflicts, unsaved text, source divergence and failed commands retain visible owner-local explanation and recovery, not toast-only disappearance.
- **No workflow mutation on a historical step inspection.** The rail cell's explicit command target and its nonmutating inspection affordance are distinct accessible controls **within the same cell**, never nested HTML buttons.

The objective is less chrome, not hiding obligations. A currently required human question, proposal consent, failure reason or approval decision remains in its actual dialogue/document/review material where it must be read and acted on; it does not get cloned into an outer chrome row.

### W1. Amend P3/P4 canonical owners before UI edits

**P3:** Rewrite relevant current `docs/requirements/workbench.md» §§3.8, 11, 11.1–11.4, 14.1, 15, 17, 18 and accessibility/focus obligations **in place**: two-row chrome, exact next-cell action, combined identity editing, no generic status/notice rows, and distinction between transient toasts and durable local failures. Do not leave both "three rows" and "two rows" as alternative requirements; preserve historical stage inspection and current-attention precedence.

**P4:** Rewrite relevant `docs/architecture/workbench.md» §§4.11, 8.1–8.3, 8.4, 9, 10 and primitive-consumer ownership: one derived rail action from canonical observation; no duplicated browser workflow policy, no separate UI action bar, one toolbar composition. Correct the stale nine-column CSS illustration while keeping all **ten** stages. Align `docs/architecture/workbench-theme.md» §§8.2/10 and theme geometry with the new compact height budget, retaining Astryx foundation composition and the existing three responsive classes. No parallel stylesheet/primitive hierarchy.

**Exit:** Normative topology and interaction laws exist once at their owners; dependent docs contain only local consequences. All old contradictory identity/rail/attention/height obligations in the live owners are removed, not appended around.

### W2. Single shared toolbar with exact WorkItem actions

**Owners:** `ui/src/app.tsx», `ui/src/WorkItemWorkspace.tsx», `ui/src/WorkItemIdentityRow.tsx», `ui/src/primitives/WorkbenchToolbar.tsx», `ui/src/primitives/WorkbenchAppShell.tsx» and `ui/src/primitives/WorkbenchWorkItemShell.tsx» as necessary.

- For selected WorkItem routes, compose the shared application toolbar with the actual WorkItem title and its existing exact mutation/confirmation controls **once**. Queue/Settings retain the same shared global toolbar without a WorkItem segment. Do not render both a global toolbar and another WorkItem identity header. Preserve one title-save mutation owner, current expected source SHA, dirty guard, archive confirmation/lockout and context toggle.
- Arrange left-to-right: product/queue navigation → Project (with switch where valid) → truncated WorkItem title + local Edit → Context/Archive → OpenCode/status shortcut → Settings → Theme. Preserve visible/focusable controls without a second row on desktop; collapse secondary utilities with labels/menu on narrow screens.
- Title edit replaces the existing title in the same row, with local Save/Cancel and exact error. Do not move title editing to the Work request document or add a new top-level editing line. Content and focus survive concurrent observation refresh and browser navigation guards.

**Exit:** Only one WorkItem title appears in persistent chrome; exactly one global header is rendered, with working Edit, Context, Archive and global utilities.

### W3. Canonical actionable rail, not another action adjacent to it

**Owners:** existing pure `src/core/lifecycle.ts»/`src/core/workflow-observation.ts» decisions and the current command-admission consumer in `ui/src/WorkItemWorkspace.tsx»; `ui/src/WorkflowRail.tsx» and `ui/src/primitives/WorkbenchRail.tsx» are presentation/interaction only.

- Derive the **exact next eligible action and owning stage cell** from the same coherent observed WorkItem/Run/approval/recovery/currentness state and existing command eligibility. The browser must not infer it from numerical stage order or the existence of a label.
- **IDEA → R1 example:** Work request remains the CURRENT reached stage; the **Research** cell (still UNREACHED until admitted transition) presents the explicit **Start Research** action. Its activation invokes the existing exact start command once; only accepted daemon evidence changes reach/current stage. Never fabricate "Research reached" from an actionable affordance.
- In R1/R2/DESIGN/PLAN/R3, current-stage eligible Retry/Resume/Reconcile or appropriate continuation appears **inside that owning step's cell** rather than an external banner. Processing/ready/action-required/blocked/stale/complete summary is conveyed inside the relevant cell using the current closed status language.
- Human-facing proposal acceptance, complex sign-off, task verification, required-input composer and other decisions that require examining substantial evidence retain their action in the owning material; the rail can navigate/focus that material without offering a premature "Approve" shortcut.
- When a cell supports both inspection and a mutation command, expose **two clearly distinguished sibling hit targets within the same cell**. No nested buttons, click bubbling causing mutation from navigation, implicit Start by selecting historical material, or disabled-button trap. Maintain exact focus/keyboard labels (e.g., "Inspect Research", "Start Research"). The non-actionable nine cells remain nonmutating inspection/navigation.
- No new persisted workflow-stage/action projection and no second "canStart" implementation inside the rail. Changed/stale observation disables the action until coherent reobservation; pending mutation prevents repeated submission.

**Exit:** The Research step itself is the Start Research button in the IDEA screenshot, with no standalone action above the document; historical inspection and command admission remain independently proven.

### W4. Remove redundant attention and document chrome

**Owners:** `ui/src/WorkItemWorkspace.tsx», `ui/src/primitives/WorkbenchAttention.tsx», `ui/src/primitives/WorkbenchSurface.tsx», `ui/src/primitives/WorkbenchDocument.tsx», `ui/src/DocumentWorkspace.tsx», `ui/src/documentation-git.tsx» and their current component consumers.

- Delete the generic ready banner's **rendering/space allocation** and standalone current-owner Start/Retry/Resume button placement when owned by the rail. Do not merely hide the banner with CSS while leaving an empty structural region or duplicate focus target.
- For Work request material, render the source body directly. The toolbar already owns WorkItem title; the rail already owns "Work request" stage identity. Remove duplicate heading, subtitle and a detached Edit row. Keep meaningful Markdown headings and body text, exact source editor and local dirty feedback.
- Source/Git save commands live in the relevant editor's existing compact action area. An always-present Git state slab is removed; accessible contextual Git status/commit review remains available **when relevant**. Successful transient saves show a nonblocking notification; an actionable stale/conflict/failure remains attached to the exact source field/effect and cannot disappear before resolution.
- Apply the same no-duplicated-stage-heading discipline to Research, Requirements, Solution design, Plan, Readiness, Approval, Implementation, QA and Complete. Do not remove step-local details that are needed for current decisions, evidence review, audit or safety.
- Preserve existing source-to-Git separation: an editor Save is **not** an implicit Git commit; the Git commit stays explicit and path/hash-reviewed under existing P6 contracts.

**Exit:** Neither duplicate title/status nor generic banner consumes height above the first Work request field. All source operations and error recovery still work.

### W5. Geometry, adaptive behavior and accessibility

**Owner:** reconstructed shared primitives and existing `ui/src/theme.css», under canonical theme P4 and pinned Astryx API.

At **1914 × 946 px** reference desktop viewport, measure actual DOM boxes:

| Region | Binding target |
| --- | --- |
| Single consolidated toolbar | **40–44 px**, stable, no title-induced wrap |
| Complete ten-step rail | **44–56 px**, at least 50% reduction from screenshot-era multi-track rendering |
| Separate identity/action/status banners above primary | **0 px** |
| Top of first substantive Work request section ("Requested outcome" for the supplied fixture) | **≤ 160 px** from viewport top |
| Net chrome to first substantive content | At least **2×** reduction vs supplied screenshot at matching viewport and content |

On 1280+ wide, 800–1279 medium and <800 narrow, keep one rail (horizontal overflow/compact labels where necessary), visible current status/next action, stable placement, no clipped focusable target and no accidental stage mutation. Respect minimum hit area, accessible name, contrast/hover/focus themes, browser zoom and screen readers. Do not shrink text below useful readability or put the only blocker text into a hover tooltip. Verify Light, Dark and System without remounting the editor or losing unsaved buffers.

**Exit:** Measured geometry and functional interaction pass together, not screenshot similarity alone.

## 5. Exact execution waves, source custody and proofs

| Wave / task | Owner and required output | Completion witness |
| --- | --- | --- |
| **A-01** | Coherent P3/P4/P6 owner rewrites described in S1 and W1, in-place by unique anchors, preserving unrelated authority. | Full documentation diff audit; no contradictory live contracts; current instructions and manifest references resolve. |
| **S-02** | Strict selector union and pure matching in S2. | Exact pure unit test for required/project/project+concern with empty concerns and historical schema. |
| **S-03** | Reclassified packaged assignment corpus and exact expected method matrix in S3. | 22 assignments with asserted effective IDs across three project fixtures. |
| **S-04** | Saved-configuration review/adoption, idempotent expected-hash command and display in S4. | Upgrade, cancellation, stale-write, restart and retained-Run invariants. |
| **S-05** | Workflows Settings project-only/concern modes, effective preview and inactive diagnostics in S5. | Rendered Settings + actual daemon persistence, empty-manifest scenario. |
| **W-02** | Consolidated toolbar and same-row edit/Context/Archive in W2. | Rendered browser geometry + all current mutation/focus guards. |
| **W-03** | Pure rail action binding and rail-cell interaction in W3. | IDEA exact Start in Research cell; historical click never mutates; stale/pending refusal. |
| **W-04** | Source/document and attention-chrome consolidation in W4. | Source body first, no duplicate rows, exact editor/Git operations. |
| **W-05** | Theme/spacing/responsive/a11y geometry in W5. | Layout bounding-box and screenshots across sizes/themes, keyboard and focus proof. |
| **V-06** | Cross-feature and real productive validation (see §6). | Complete required focused matrix, exact candidate mechanical/packager gates, no unowned failures. |
| **P-07** | Audit and publish under existing 0.6.0 PR only. | Clean tree; temporary workflows removed; PR checks and required review evidence. |

**Sequencing:** A-01 must complete before product edits. S-02 precedes S-03/S-04/S-05. W-02 and W-03 may proceed independently after A-01; W-04 consumes W-02/W-03; W-05 after composition. V-06 then P-07. Scope-expanding behavior or new P1–P6 decisions must return to its canonical owner before implementation; do not infer an answer from implementation WIP.

**Collision and editing discipline:** Do not delegate overlapping file mutations. Pin branch HEAD; each coherent documentation change uses Read → Apply → exact unique-anchor Edit → full staged tree/blobs Audit diff → one Commit. Subsequent production changes follow the same narrow owner discipline and are batched at stable verification checkpoints; no force updates, no second branch, no direct master delivery. Previous 0.6.0 tests and temporary verification workflows are evidence in flight, not automatic PASS.

## 6. Mandatory UAT evidence and negative matrix

**S-UAT-01:** Start an ordinary newly created WorkItem in READY `pontivus-awb» with no defined concerns. Confirm that the Workflows Settings Project chooser includes `pontivus-awb», that Concern has no invented options, and that current workflow assignment resolves a meaningful global baseline. Start the Run and inspect its retained bound methods and actual provider-facing instructions.

**S-UAT-02:** Bind one skill to `pontivus-awb» Project scope with no Concern, save exact expected hash, restart daemon, and prove a subsequent Run receives it while another Project does not. Bind a separate skill to a real manifest concern and prove WorkItem/task classification controls its admission.

**S-UAT-03:** Exercise an existing saved configuration made under pre-remediation 0.6.0: observe inactive Order references; preview recommended baseline; cancel with zero byte changes; explicitly adopt; preserve local skills/prompts/models and old Run binding identity; replay safely; reject a stale whole-config save.

**W-UAT-01:** At IDEA, assert exactly two persistent rows, 10 rail cells, and the next **Research cell** is the only Start Research action; Work request remains CURRENT and Research UNREACHED until accepted command. Hit the Research cell with mouse/keyboard and verify precisely one daemon Start, then correct current/reached projection. Inspect Work request/history without Start.

**W-UAT-02:** Across R1/R2/DESIGN/PLAN/R3 blocked/processing/proposal/retry/reconcile states, action remains in exact stage cell when it is a safe direct command; evidence-dependent approval decisions remain owned by their content. Stale observations and pending mutation do not allow duplicates, foreign commands or premature advancement.

**W-UAT-03:** Title Edit/Save/Cancel and Context/Archive operate in the one header, retain expected hash/conflict/confirmation, and do not mount an identity row. All global links and theme controls remain reachable. Dirty-buffer route protection survives keyboard navigation and breakpoint/theme transitions.

**W-UAT-04:** In Work request, confirm no repeated "Work request", no "Canonical human-authored work definition", no duplicate WorkItem title, no generic ready banner, and no standalone Git-status row. Editing and explicit Git review/commit remain distinct and working; successful save notification is transient; unresolved errors stay visibly attached.

**W-UAT-05:** Use browser bounding boxes at 1914 × 946, 1366 × 768, 1024 × 768, 768 × 900 and 390 × 844; report exact toolbar, rail and first-content coordinates. Assert reference desktop budgets in W5. Test Light/Dark/System, zoom, keyboard/screenreader labels, overflow, focus restoration, and no unsupported duplicate navigation bars.

**V-UAT-06:** Run real integrated daemon HTTP/persistence/browser tests for Settings save, exact instruction selection, stage Start, Run binding and source/Git custody; rerun impacted installation/upgrade tests and existing required scenario inventory. Proof may reuse existing tests when they assert the actual new behavior, but do not weaken or rename old requirements just to produce green. Productive provider cases use the pinned runtime/Drive/Chromium boundary where required; simulated browser network responses alone are insufficient.

**V-UAT-07:** Before calling **UAT ready**, require: canonical authority amended; S and W worksets implemented; all above proofs passing on the **same exact commit**; normal format/lint/TypeScript/build/release archive gates passing; no temporary verification workflows in candidate tree; no open critical issue, waived test or unexplained installed-provider failure. **UAT ready** permits human acceptance testing; it is not itself installed UAT PASS, public release certification, PR merge or tag permission.

## 7. Defect routing and prohibited shortcuts

- If the Project picker is empty because **no READY configured project exists**, show that exact readiness blocker; do not manufacture a project or bind to a different repository.
- If a Project is READY but has no concerns, Project-only method selection must still work. Do not require an optional concern to operate the entire Skills feature.
- If an existing saved setup still uses old `order» defaults, do not silently "fix" it by overwriting local bytes. Make the effective-versus-saved difference obvious and provide explicit review/consent.
- If the workflow rail shows Start on an unreached stage, that is a **command affordance**, not forged reach history. Its owning daemon transition remains the only authority.
- If a critical failure needs sustained human attention, show it in the actual owning material; "toast-only" does not satisfy error/consent/custody visibility.
- If moving toolbar ownership would create a second title mutation owner or copied workflow state, recompose the existing shared shell/components instead. Do not add an independent header state mirror.
- If a provider/CI/installed proof fails, fix the identified source owner and rerun invalidated evidence, not the test oracle without proving its obsolescence.
- The existing December 9 plan's incomplete certification and any current temporary GitHub Actions scaffolding are separate closure obligations; clean them before candidate UAT disposition, do not claim inherited success.

**Definition of done:** A connected project without any manifest concerns can intentionally configure and execute the correct workflow skills, and the same WorkItem's UI is operated through one compact toolbar plus one **actionable ten-step rail**, leaving the document immediately usable, with permanent UAT regression evidence and no unrelated semantic change.
