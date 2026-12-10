# Order 0.6.0 — Project-effective workflow skills and integrated Workbench implementation plan

**Date:** 2026-12-10  
**Disposition:** Implementation-ready, operator-authorized UAT remediation; not a UAT PASS or release certificate.  
**Delivery:** Existing `release/v0.6.0` branch and existing PR #96 only. No release tag, master update, version bump, automatic project-manifest rewrite or automatic modification of a live user installation.  
**Scope:** Two new UAT blockers reported by the operator: (S) shipped/persisted workflow-skill applicability to real configured Projects, including Projects without any manifest concerns; (W) document-first Workbench spatial/interaction redesign integrating the next workflow action into its exact rail cell and removing duplicate persistent chrome.  
**Relation to predecessor work:** Extends the December 1 UAT WorkItem and the December 9 closure plan with a separately authorized product/UX and configuration correction. It does **not** retroactively redefine the December 9 plan's restricted scope, certify its open tests, or rewrite historical evidence.

## 1. Authority and non-negotiable outcome

The implementation is **authority-driven, not preservation-of-current-code-driven**. These operator decisions are the target behavior; existing CSS, component arrangements, tests and saved configurations are defect/reuse evidence, not desired-state authority. The first implementation wave amends existing canonical owners before changing production.

Resolve the current authority graph through root `pontivus-order.toml` and `AGENTS.md`. Exact governing owners:

- P1: `GW-DOC-SYSTEMS-GOVERNANCE-PYRAMID-V1` and `GW-DOC-PROJECT-GOVERNANCE-INTEGRATION-V1` (project defaults, applicability, ownership).
- P3: `GW-DOC-WORKBENCH-UX-V2` (workflow interaction, status, information hierarchy, responsive behavior), and `GW-DOC-INSTALLATION-READINESS-V1` for productive settings/readiness consequences.
- P4: `GW-DOC-WORKBENCH-COMPONENT-ARCHITECTURE-V2`, `GW-DOC-WORKBENCH-THEME-V1`, `GW-DOC-TECHNICAL-ARCHITECTURE-V3` (especially engineering concerns and Settings), and `GW-DOC-OPENCODE-INTEGRATION-V1` (effective instruction admission).
- P6: `GW-DOC-CANONICAL-CONTRACTS-V3` for any change to the existing strict instruction-selector shape or retained instruction evidence.
- Delivery: `GW-DOC-PUBLIC-REPOSITORY-DELIVERY-V2`, single `release/v0.6.0` campaign branch, one PR, normal checks.

**S — Product outcome.** Every supported, configured READY project receives the workflow's genuinely universal role/stage method by default, without pretending it is the internal `order` project or requiring an invented concern classification. Optional project-specific skill selection works with or without manifest concerns; optional concern-specific selection requires a real exact manifest concern. Saved installations are auditable and explicitly remediable; historical Runs retain their original immutable instruction selection.

**W — Product outcome.** For a selected WorkItem, exactly **two persistent horizontal chrome rows** precede the principal material: (1) one consolidated application + WorkItem toolbar, and (2) one compact ten-stage workflow visualizer. The visualizer itself carries stage orientation, current status and the next eligible workflow command in the appropriate stage cell. It never gains an adjacent Start/Retry/Resume banner, separate process status line, generic step title or standalone Git-state row. Document content is the primary visual target.

**Scope limits.** Do not redesign the lifecycle, source/Git custody, human approval, review, recovery, installed-provider authority, model assignment or project taxonomy. Do not invent DTOs, second workflow stores, a generic orchestration layer, project registry or adapter compatibility facade. Do not make a stage reachable merely by showing an actionable button. Source-backed user content and saved local configuration must not be overwritten to conceal defects.

## 2. Confirmed evidence and boundaries

| Evidence (inspection of 0.6.0 tree) | Implication |
| --- | --- |
| Packaged `resources/agent-instructions.json` contains **22 assignments**, **231 conditional bindings** all scoped to `projectId: "order"`, and **41 existing required skill placements**. | The shipped method corpus is specialized to Order's own repository; there is no valid assumption that all conditionals apply to an adopting project. |
| `src/core/agent-instructions.ts` `resolveInstructionMethod` matches a conditional only when both project and concern match. | For `pontivus-awb` with no concerns, these packaged conditionals do not match; required skills remain available. |
| Connected project `pontivus-awb` has a repository manifest bootstrap with `projectId = "pontivus-awb"` and no `[concerns.*]` in the inspected master revision. | No concern choices are expected until the project declares them. The UI must not manufacture concern IDs. This observation is not proof of the user's live installed configuration. |
| `ui/src/WorkflowsSettings.tsx` reads configured READY repositories/projects/manifest concerns, and labels retained nonmatching bindings inactive. | New project/concern selection is filtered correctly, but there is no first-class project-only conditional and the effective result is insufficiently clear. |
| `src/shell/agent-instructions-config.ts` prefers persisted local instruction bytes to newly shipped defaults. | Updating the packaged JSON alone cannot repair existing saved installations. |
| `ui/src/WorkItemWorkspace.tsx` currently composes a separate identity row and `WorkbenchAttention` generic Start banner; `WorkbenchRail` renders number, label and status in separate tracks; `DocumentWorkspace` adds another Work request heading/Git status/action. | Duplicate component ownership drives the excessive first-content position, not merely large padding. |
| Screenshot supplied by operator, 1914 × 946 px, WorkItem "Another uat". | Visual defect reproduction/reference only, not a new authority or a substitute for browser measurements. |

The current implementation's non-mutating rail-selection rule, three-row stable chrome, and separate identity bar directly conflict with the newly authorized user interaction. Amend the precise P3/P4 owners; do **not** add a contradictory addendum or attempt a CSS-only workaround.

## 3. S — Skill applicability decision and implementation tasks

### S0. Semantic decisions (binding for this tranche)

1. An instruction assignment is still selected by the **existing** `kind / stage / role / qa` key. Each assignment has one prompt, a set of **required skills** (globally effective for that key), and optional **conditional skills**.
2. Required means genuinely applicable regardless of project ID and concerns. It does not mean "every packaged specialized skill becomes required."
3. Conditional skill selectors have exactly two admitted modes:
   - **Project-scoped:** existing skill ID plus an exact configured READY `projectId`, with no `concernId`; matches that Project regardless of the WorkItem's concern set.
   - **Concern-scoped:** existing skill ID plus an exact configured READY `projectId` **and** concern ID present in that Project's validated manifest; matches only when the canonical resolved WorkItem/task concern set includes that ID.
4. A Project with an empty `concerns` map remains valid. Its project selector is populated, and its concern-specific selector explains that no concerns are defined. It can still use globally required and project-scoped methods.
5. No implicit project wildcards, invented global Project, fallback to `order`, name-similarity matching, automatic concern creation, or silent re-scoping. An inactive exact reference is visible as inactive and never applied.
6. Each new Run binds the **resolved** exact methods/model/prompts/skill content and selection reason at admission; preexisting Run bindings are immutable. Changes to settings affect only subsequent admissions under existing lifecycle law.

### S1. Authoritative specification alignment

**Edit existing owners:** project governance integration §11, technical architecture §10 and Settings concern, installation/readiness where relevant, OpenCode integration effective-instruction contract, and P6 canonical contracts for the exact selector union. Explicitly distinguish project-level conditionality from project concern IDs. Preserve authority/context resolution and project-manifest grammar: `concerns` remains optional. Update dependency references, acceptance semantics and tests at their existing owner; no shadow specification.

**Exit:** All owners agree that a configured Project without concerns can obtain useful globally required/project-scoped workflow methodology, while only actual manifest concerns authorize concern-scoped bindings.

### S2. Strict canonical selector shape and pure method resolution

**Exact existing owners:** `src/core/contracts.ts` (`InstructionConditionalSchema`, `refineInstructionConfig`, `InstructionMethodSchema`), `src/core/agent-instructions.ts` (`resolveInstructionMethod`), `src/daemon/settings.ts` (`validateInstructionSelectors`). The shell configuration owner remains the same; no new storage owner is permitted.

- Extend the current strict `InstructionConditionalSchema` to accept the **existing** `{ skillId, projectId, concernId }` and **new** project-only `{ skillId, projectId }` alternative. Update `refineInstructionConfig` duplicate identities for both forms without synthesizing an empty-string or undefined concern. Keep the existing v1/v2 saved configs readable, existing prompt/assignment IDs unchanged, and no DTO or parallel schema.
- Update the **retained evidence contract**: `InstructionMethodSchema.skills[].matches` currently requires both projectId and concernId. It must also accept a project-only `{ projectId }` match while retaining old exact `{ projectId, concernId }` evidence. New bindings must distinguish why a skill was selected. Existing Run/binding bytes and their hashes are never rewritten or reinterpreted.
- In pure `resolveInstructionMethod`, select genuinely required skills first, followed by exact project-only and then applicable exact concern selectors, deduplicate by skill ID and preserve deterministic ordering. No implicit wildcard or project name inference.
- In daemon `validateInstructionSelectors`, compare the **exact old/new identities**: a newly introduced project-only selector needs a configured READY Project; a newly introduced concern selector additionally needs that Project's exact manifest concern. Unchanged inactive selectors remain retained without being rehomed. Browser add/edit/equality and list keys follow the same two-mode identity.

**Exit:** Full kind/stage/role/QA, no-concern, two-project isolation, duplicate identity, old-schema/readback and immutable retained-Run tests pass.

### S3. Reconstruct shipped default assignments from actual intended applicability

**Owner:** `resources/agent-instructions.json` and its existing catalog/packaging tests.

- Review the 22 assignments and 231 existing Order-specific conditionals **individually by skill identity and workflow role**. Classify each as (a) universally applicable required methodology; (b) project-only specialization, explicit to an actual Project; (c) concern specialization valid only for the intended Project and manifest; or (d) deliberately inactive retained/reference-only. Record the classification and reason in this WorkItem's implementation evidence, not in a second normative defaults specification.
- Refine only the existing assignment fields so every admitted stage/role has a meaningful universal baseline. Preserve the **existing skill identities**, prompt IDs, 22 assignment keys and reviewed catalog provenance: `assertFixedInstructionInventory`/`assertInstructionCatalogIntegrity` validate old saved configurations against shipped inventory. Never introduce a new mandatory shipped skill ID that makes a previous installation fail on read. Retain genuinely Order-specific concern bindings where valid; do not copy them wholesale to `pontivus-awb` or promote specialized UX/backend/destructive-testing skills indiscriminately.
- Prove all 22 assignments against (a) the `order` project and its real concerns, (b) a READY non-Order project with zero declared concerns, and (c) a READY non-Order project with an explicit concern. Assert the exact effective skill IDs, not merely the count.

**Exit:** Fresh install methods are substantive and correct for non-Order projects; the original specialized Order behavior is preserved where genuinely applicable.

### S4. Existing saved installations: exact, operator-approved retroactive adoption

**Existing owners:** the actual installed saved file is `join(runtime.stateRoot, "agent-instructions.json")`, read/written solely by `src/shell/agent-instructions-config.ts` (`readAgentInstructionsState`/`writeAgentInstructionsExpected`). The daemon already exposes `saveAgentInstructionsExpected` in `src/daemon/settings.ts`; the Settings browser already has `AgentInstructionsSettings.saveConfiguration`, GET/PUT and whole-document `expectedSha256`. **Reuse them**; no migration database, second settings writer or new endpoint if the existing PUT suffices.

- **Preflight the actual installation:** after the 0.6.0 upgrade, observe its configured/READY project IDs and manifest concerns, saved instruction SHA/configuration, currently effective methods and new packaged recommendations. Absence of a saved file means the shipped configuration is effective; presence means persisted bytes override new defaults. Do not infer the installed file from GitHub or rewrite it at startup.
- The existing persisted schema does **not** record per-assignment origin/provenance. Only entries matching a **verifiable exact historical shipped baseline** may be called unmodified defaults. All other differences are ambiguous/user-owned and preserved unless explicitly reviewed. Do not silently decide that a saved difference is a local edit or that an `order` binding should become a binding for another Project.
- Refine the existing Workflows Settings to propose a deterministic before/after diff per assignment and actual connected Project. Show inherited required skills, project-only/concern-specific effective skills, inactive old `order` references, and changes recommended by the **new** packaged baseline. Preserve skill text/IDs/origin, user prompts, model overrides and unrelated/manual bindings by default. Ambiguous references require explicit per-entry disposition; default is retain.
- Let the operator inspect, cancel or explicitly confirm `Apply recommended workflow-skill defaults`. Save through the **existing** typed, serialized, expected-SHA whole-document PUT; no auto overwrite, hidden retry, project-manifest rewrite, alteration of existing Run evidence or provider replay. Stale/busy/readback errors preserve original bytes and draft. Read back exact effective state and make reapplication idempotent.
- **Installed remediation is not complete after CI:** install/update the candidate in the **current user installation**, observe and record the real old saved SHA, perform the approved migration, restart/read back the actual installed state, and verify a **newly admitted real Project Run** has the correct retained skill binding and provider-visible instructions. If this installation cannot be accessed or the operator has not accepted the preview, report it as open UAT work rather than claiming retroactive completion.

**Exit:** Old installed instructions remain loadable with unchanged local customizations; new real-Project methods work after explicit adoption, and cancellation, concurrency conflict, restart, no-op reapply and unchanged historical bindings are proven.

### S5. Workflows Settings: precise selector, preview and adoption refinements

**One existing UI owner:** `ui/src/WorkflowsSettings.tsx` (`readyProjects`, `projectOptions`, `concernsFor`, `sameReference`, `validReference`, `referenceStatus`, `addConditional`, `applyConditional`, `missingConditional`, reference rows/addFields). Preserve its existing `WorkbenchForm`, `Selector`, `MarkdownEditor`, dirty/conflict guards, repository/project queries and `saveConfiguration`.

- The Project selector continues to show **real configured READY** Projects only; a missing Project must be shown as an installation readiness issue, never replaced with a fabricated value.
- In the same form, add a clear `Project` / `Project + concern` applicability choice: the former saves `{ skillId, projectId }` and **does not require/display** a Concern field; the latter saves `{ skillId, projectId, concernId }` using only that Project's validated manifest concerns. Reset an obsolete concern only on a relevant Project/mode change. Keep exact stable row identity and unchanged inactive references.
- For a READY Project without concerns, present: **"This project's manifest defines no concerns; project-scoped skills remain available."** Show project-only editing as valid, and concern-specific editing as unavailable without suggesting a phantom concern taxonomy.
- Reuse the same Settings configuration query and pure `resolveInstructionMethod` semantics for a selected connected Project/WorkItem where classification is known. Display **effective** required/project-only/concern-specific skills separately from **saved but inactive** Order-specific references and packaged recommendations; never present inactive bindings as provider-applied.
- Integrate the S4 explicit adoption preview into this existing page and its whole-document guarded Save/Cancel flow; do not introduce a second Settings destination, HTTP shape, repository registry or specialist settings editor.

**Exit:** Browser + actual daemon tests demonstrate one no-concern Project adds and persists a project-only skill, a valid concern is required only for concern-scoped skills, and the upgrade review preserves all unrelated settings.

### S6. Productive and integration verification

**Owners:** `tests/agent-instructions.test.ts`, `tests/daemon-settings.test.ts`/existing scenario owner, `tests/workbench-browser.test.ts`, and actual installed-provider certification where affected.

- Start a newly admitted ordinary STAGE Run on a READY non-Order Project with no concerns; inspect retained instruction binding and provider-facing method text. Prove exact expected required/project-only skills and absence of unrelated Order-specific skills.
- Add a real Project concern and WorkItem classification; prove concern-scoped skill applies only to the matching classified WorkItem and never to an unclassified one. Prove exact project and source isolation for two concurrently configured repositories.
- Test an upgraded saved configuration: preview, explicit adoption, hash conflict, restart persistence, unchanged pre-admission Run bindings, no auto migration. Test missing/removed/disconnected Project and missing concern displays.
- Exercise actual daemon/HTTP Settings command handling; mocked browser-only selectors are supplementary evidence, not an end-to-end substitute.

**Exit:** No effective methodology is inadvertently absent because the Project is not `order` or has no concerns; optional specializations remain correctly selective.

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

**P3:** Rewrite relevant current `docs/requirements/workbench.md` §§3.8, 11, 11.1–11.4, 14.1, 15, 17, 18 and accessibility/focus obligations **in place**: two-row chrome, exact next-cell action, combined identity editing, no generic status/notice rows, and distinction between transient toasts and durable local failures. Do not leave both "three rows" and "two rows" as alternative requirements; preserve historical stage inspection and current-attention precedence.

**P4:** Rewrite relevant `docs/architecture/workbench.md` §§4.11, 8.1–8.3, 8.4, 9, 10 and primitive-consumer ownership: one derived rail action from canonical observation; no duplicated browser workflow policy, no separate UI action bar, one toolbar composition. Correct the stale nine-column CSS illustration while keeping all **ten** stages. Align `docs/architecture/workbench-theme.md` §§8.2/10 and theme geometry with the new compact height budget, retaining Astryx foundation composition and the existing three responsive classes. No parallel stylesheet/primitive hierarchy.

**Exit:** Normative topology and interaction laws exist once at their owners; dependent docs contain only local consequences. All old contradictory identity/rail/attention/height obligations in the live owners are removed, not appended around.

### W2. Refine the existing shared toolbar; do not recreate the Workbench shell

**Exact current component graph:** `ui/src/app.tsx` renders `WorkbenchToolbar` into `WorkbenchAppShell`'s `AppShell.topNav`; nested `WorkItemWorkspace.tsx` owns title edit, source-SHA guard, Context, Archive, confirmations and its `WorkItemIdentityRow`. `WorkbenchWorkItemShell` owns the existing `Layout`, rail, primary material and Context panel/Drawer. **All remain reusable.**

- Add one stable **WorkItem-scoped content slot** within `WorkbenchToolbar`, populated by the already-mounted `WorkItemWorkspace` identity/action subtree (a React portal into the existing toolbar is acceptable). The workspace continues to own title/Archive mutation state and callbacks. Do not copy command ownership to `App`, add toolbar state mirrors, or remount the editor on routine observation refresh. Queue and Settings retain the same global toolbar without a WorkItem slot.
- Remove **only** `WorkbenchWorkItemShell`'s duplicated identity region; keep the existing `Layout`/Context Drawer, responsive ownership and rail. Reuse the local `WorkItemIdentityRow` editor/action composition as the top toolbar slot instead of wholesale replacing it. `WorkbenchAppShell` and the pinned Astryx shell remain intact.
- Order the unified header as product/queue → configured Project/switch → one truncated WorkItem title with same-line Edit/Save/Cancel → Context/Archive → OpenCode → Settings → theme. Preserve one expected-hash title save, exact disabled/confirmation semantics, accessible focus and one-line stable desktop geometry; collapse lower-priority utilities only at constrained widths.

**Exit:** A single existing toolbar carries the interactive WorkItem identity exactly once; the three-row shell duplication is gone without a new state owner, new navigation system or changed source/Archive commands.

### W3. Refine the existing ten-step rail into the action owner

**Exact current graph:** `WorkItemWorkspace.tsx` already derives `railItems` using `deriveWorkflowRail` and computes `canStart`, `canRetry`, `canResume`, `canReconcile`, currentness, dirty/pending guards and exact mutations for `currentOwnerAction`. `WorkflowRail.tsx` maps canonical labels/status into `WorkbenchRail.tsx`, whose `<nav><ol><li>` and ten buttons are reusable.

- Reuse the **same** existing command admissions/handlers; attach the direct command to its exact owning rail item, without a new workflow decision engine or a second state store. `WorkflowRail` translates existing policy into an admitted `action` prop, while `WorkbenchRail` remains domain-blind. Keep all ten stage cells and the current-state/reach projection.
- **IDEA example:** Work request is still CURRENT; the next **Research cell itself** is the primary `Start Research` button although Research is UNREACHED until daemon acceptance. Do not render a detached Start button or claim the stage reached before the authoritative transition.
- For an already current stage, its admitted direct Retry/Resume/Reconcile is displayed in that same cell. Processing, blocked, stale and action-required text is compactly integrated there. Complex proposal/consent, human-input, sign-off, QA and evidence-review actions remain in their owning document/dialogue material; rail selection focuses them instead of approving prematurely.
- When a cell is actionable, the **primary hit target is the cell command**. If inspection of that same cell is necessary, supply a subordinate accessible sibling inspection target **inside** it; never nested buttons or a separate row. Other cells retain non-mutating `onSelect`. Stale observations, dirty buffers and in-flight requests disable the existing command; one click must produce at most one admitted mutation.

**Exit:** Clicking or keyboard-activating the **Research step itself** starts Research when admitted; historical navigation is observational; all relevant real daemon admission/refusal tests pass.

### W4. Refine source and attention composition without replacing feature renderers

**Exact existing owners:** `WorkItemWorkspace.tsx` creates `currentInteractionAttention` and `currentOwnerAction`, passing them into `PreSignoffStageWorkspace`, `ReadinessWorkspace`, `SignoffReview` and other material renderers; `DocumentWorkspace.tsx` creates source/lifecycle `WorkbenchDocument` instances; `MarkdownEditor.tsx` already has a `toolbarAccessory` slot; `documentation-git.tsx` already owns the guarded Git status/action/review/feedback.

- Remove **generic ready-banner rendering and reserved height**, and remove each duplicate `currentOwnerAction` where the rail now owns that direct command. Preserve genuinely local unresolved blockers, required-input questions, proposal/approval decisions, independent-attempt options, historical return and error/recovery content in their current step material. Do **not** delete or wholesale reimplement `WorkbenchAttention` or `WorkbenchSurface`; they remain useful when a true attention owner needs them.
- For the Work request source **instance**, omit the redundant `WorkbenchDocument` "Work request" title/description/status presentation. Do **not** globally remove headings for other documents that need document identity or currentness. Preserve exact persisted Markdown bytes and its real headings: suppress only provable duplicate **presentation**, never strip a canonical title from source to improve geometry.
- Reuse `MarkdownEditor.toolbarAccessory` for `DocumentationGitAction` and its existing in-place Edit/Save/Cancel controls. Keep `DocumentationGitReview`, exact Git precondition/path/hash confirmation, `DocumentationGitFeedback` blockers and editor dirty/conflict feedback. Do not combine editor Save with Git commit. Remove the permanent "Saved to project, not Git" chrome row; Git state remains accessible contextually when relevant.
- No separate Toast component currently exists in `ui/src/primitives`; if transient save notifications are needed, use a verified pinned Astryx foundation leaf through the existing app composition, without a second global framework. Never use toast-only feedback for unresolved stale writes, blockers, failed commands or review consent.
- Apply duplicate-identity removal selectively across the ten step renderers without changing their content, metadata, Run history, typed command inputs or workflow semantics.

**Exit:** The source body is dominant directly beneath the two chrome rows; no repeated Work request heading, standalone Git-state strip or generic Start banner, with all actual editing and Git effects preserved.

### W5. Geometry, adaptive behavior and accessibility

**Owner:** narrow geometry updates to the **existing** `WorkbenchToolbar`, `WorkbenchRail`, `WorkbenchWorkItemShell`, source `WorkbenchDocument` composition and their `ui/src/theme.css` selectors, under the pinned Astryx/theme P4 APIs; no new parallel primitives or stylesheet system.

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

**S-UAT-01:** Start an ordinary newly created WorkItem in READY `pontivus-awb` with no defined concerns. Confirm that the Workflows Settings Project chooser includes `pontivus-awb`, that Concern has no invented options, and that current workflow assignment resolves a meaningful global baseline. Start the Run and inspect its retained bound methods and actual provider-facing instructions.

**S-UAT-02:** Bind one skill to `pontivus-awb` Project scope with no Concern, save exact expected hash, restart daemon, and prove a subsequent Run receives it while another Project does not. Bind a separate skill to a real manifest concern and prove WorkItem/task classification controls its admission.

**S-UAT-03:** Verify an actual supported old saved `agent-instructions.json` loads unchanged under the new release; treat unproven customization as ambiguous; preview the exact new recommendation, cancel with unchanged bytes, explicitly adopt through current expected-SHA PUT, and prove restart persistence, local skill/prompt/model preservation, old Run binding immutability, repeat no-op and conflict refusal. **Then reconcile and verify the current user installation itself**, recording its pre/post configuration hashes and new provider-visible Run; otherwise mark installed remediation open.

**W-UAT-01:** At IDEA, assert exactly two persistent rows, 10 rail cells, and the next **Research cell** is the only Start Research action; Work request remains CURRENT and Research UNREACHED until accepted command. Hit the Research cell with mouse/keyboard and verify precisely one daemon Start, then correct current/reached projection. Inspect Work request/history without Start.

**W-UAT-02:** Across R1/R2/DESIGN/PLAN/R3 blocked/processing/proposal/retry/reconcile states, action remains in exact stage cell when it is a safe direct command; evidence-dependent approval decisions remain owned by their content. Stale observations and pending mutation do not allow duplicates, foreign commands or premature advancement.

**W-UAT-03:** Title Edit/Save/Cancel and Context/Archive operate in the one header, retain expected hash/conflict/confirmation, and do not mount an identity row. All global links and theme controls remain reachable. Dirty-buffer route protection survives keyboard navigation and breakpoint/theme transitions.

**W-UAT-04:** In Work request, confirm no repeated "Work request", no "Canonical human-authored work definition", no duplicate WorkItem title, no generic ready banner, and no standalone Git-status row. Preserve **identical canonical source Markdown bytes** while removing duplicate presentation. Editing and explicit Git review/commit remain distinct and working; transient success feedback is nonblocking, while unresolved errors remain attached.

**W-UAT-05:** Use browser bounding boxes at 1914 × 946, 1366 × 768, 1024 × 768, 768 × 900 and 390 × 844; report exact toolbar, rail and first-content coordinates. Assert reference desktop budgets in W5. Test Light/Dark/System, zoom, keyboard/screenreader labels, overflow, focus restoration, and no unsupported duplicate navigation bars.

**V-UAT-06:** Run real integrated daemon HTTP/persistence/browser tests for Settings save, exact instruction selection, stage Start, Run binding and source/Git custody; rerun impacted installation/upgrade tests and existing required scenario inventory. Proof may reuse existing tests when they assert the actual new behavior, but do not weaken or rename old requirements just to produce green. Productive provider cases use the pinned runtime/Drive/Chromium boundary where required; simulated browser network responses alone are insufficient.

**V-UAT-07:** Before calling **UAT ready**, require: canonical authority amended; S and W worksets implemented; all above proofs passing on the **same exact commit**; normal format/lint/TypeScript/build/release archive gates passing; no temporary verification workflows in candidate tree; no open critical issue, waived test or unexplained installed-provider failure. **UAT ready** permits human acceptance testing; it is not itself installed UAT PASS, public release certification, PR merge or tag permission.

## 7. Defect routing and prohibited shortcuts

- If the Project picker is empty because **no READY configured project exists**, show that exact readiness blocker; do not manufacture a project or bind to a different repository.
- If a Project is READY but has no concerns, Project-only method selection must still work. Do not require an optional concern to operate the entire Skills feature.
- If an existing saved setup still uses old `order` defaults, do not silently "fix" it by overwriting local bytes. Make the effective-versus-saved difference obvious and provide explicit review/consent.
- If the workflow rail shows Start on an unreached stage, that is a **command affordance**, not forged reach history. Its owning daemon transition remains the only authority.
- If a critical failure needs sustained human attention, show it in the actual owning material; "toast-only" does not satisfy error/consent/custody visibility.
- If moving toolbar ownership would create a second title mutation owner or copied workflow state, recompose the existing shared shell/components instead. Do not add an independent header state mirror.
- If a provider/CI/installed proof fails, fix the identified source owner and rerun invalidated evidence, not the test oracle without proving its obsolescence.
- The existing December 9 plan's incomplete certification and any current temporary GitHub Actions scaffolding are separate closure obligations; clean them before candidate UAT disposition, do not claim inherited success.

**Definition of done:** A connected project without any manifest concerns can intentionally configure and execute the correct workflow skills, and the same WorkItem's UI is operated through one compact toolbar plus one **actionable ten-step rail**, leaving the document immediately usable, with permanent UAT regression evidence and no unrelated semantic change.
