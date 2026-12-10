# Order 0.6.0 — Project-effective skills, compact Workbench and human-led lifecycle remediation plan

**Date:** 2026-12-10  
**Disposition:** Implementation-ready, operator-authorized UAT remediation; not a UAT PASS or release certificate.  
**Delivery:** Existing `release/v0.6.0` branch and existing PR #96 only. No release tag, master update, version bump, automatic project-manifest rewrite or automatic modification of a live user installation.  
**Scope:** (S) effective workflow skills for existing configured Projects without required concerns and safe retrospective Settings adoption; (W) upper toolbar/rail **and** bottom Dialogue footer/Activity-sidebar space efficiency; (H) correction of an **existing human-led lifecycle authority violation**, not a new workflow policy. All three are UAT blockers.  
**Relation to predecessor work:** Extends the December 1 UAT WorkItem and the December 9 closure plan with a separately authorized product/UX and configuration correction. It does **not** retroactively redefine the December 9 plan's restricted scope, certify its open tests, or rewrite historical evidence.

## 1. Authority and non-negotiable outcome

The implementation is **authority-driven, not preservation-of-current-code-driven**. These operator decisions are the target behavior; existing CSS, component arrangements, tests and saved configurations are defect/reuse evidence, not desired-state authority. The first implementation wave amends existing canonical owners before changing production.

Resolve the current authority graph through root `pontivus-order.toml` and `AGENTS.md`. Exact governing owners:

- P1: `GW-DOC-SYSTEMS-GOVERNANCE-PYRAMID-V1` and `GW-DOC-PROJECT-GOVERNANCE-INTEGRATION-V1` (project defaults, applicability, ownership).
- P3: `GW-DOC-WORKBENCH-UX-V2` (full Workbench geometry), `GW-DOC-WORK-LIFECYCLE` and `GW-DOC-LIFECYCLE-CONTEXT` (existing human-led workflow control), `GW-DOC-WORK-ITEM-DOCUMENT-SYSTEM-V2` (schema pins), and `GW-DOC-INSTALLATION-READINESS-V1`.
- P4: `GW-DOC-WORKBENCH-COMPONENT-ARCHITECTURE-V2`, `GW-DOC-WORKBENCH-THEME-V1`, `GW-DOC-TECHNICAL-ARCHITECTURE-V3` (especially engineering concerns and Settings), and `GW-DOC-OPENCODE-INTEGRATION-V1` (effective instruction admission).
- P6: `GW-DOC-CANONICAL-CONTRACTS-V3` for skill selectors/retained methods and historical R1 terminal evidence versus prospective R1 outcome admission.
- Delivery: `GW-DOC-PUBLIC-REPOSITORY-DELIVERY-V2`, single `release/v0.6.0` campaign branch, one PR, normal checks.

**S — Product outcome.** Every supported, configured READY project receives the workflow's genuinely universal role/stage method by default, without pretending it is the internal `order` project or requiring an invented concern classification. Optional project-specific skill selection works with or without manifest concerns; optional concern-specific selection requires a real exact manifest concern. Saved installations are auditable and explicitly remediable; historical Runs retain their original immutable instruction selection.

**W — Product outcome.** Exactly **two persistent top rows** precede WorkItem content: one combined application/WorkItem toolbar and one compact actionable ten-step rail. In Dialogue, one concise **in-flow** footer owns admitted decision/cancellation controls and the message composer; no stacked status/disabled-button/Conversation bands or transcript overlap. Activity owns one compact combined heading/filter/sort row, with chronology dominating height and related material accessible but bounded.

**H — Existing human-led lifecycle authority, violated by current code.** For CHANGE/DEFECT Research, an AI's factual assessment (including evidence suggesting a claim is disproven, duplicate or already satisfied) is **not authority to choose closure or terminate requested work**. The operator has always owned progression, revision, return and discontinuation. The present provider-proposed negative R1 outcome → human-ACCEPT → automatic COMPLETE path turns an AI dismissal verdict into a workflow destination. Restore the governing boundary **for new admissions**, without deleting historical outcomes, prior human consent or creating another automatic closure route. R1 factual reports remain readable; INVESTIGATION/AUDIT lawful human-accepted completion remains valid.

**Scope limits.** Preserve existing human-led lifecycle stages, source/Git custody, human acceptance, recovery, installed-provider authority, model selection and project taxonomy. **Correct only the unauthorized new CHANGE/DEFECT Research-terminal admission.** Agent findings remain advisory. Do not delete historical terminal values, rewrite accepted Runs or pinned schema identity, invent another closure command, DTO, state store, controller, replacement Chat framework or registry. Preserve authored source and saved settings.

## 2. Confirmed evidence and boundaries

| Evidence (inspection of 0.6.0 tree) | Implication |
| --- | --- |
| Packaged `resources/agent-instructions.json` contains **22 assignments**, **231 conditional bindings** all scoped to `projectId: "order"`, and **41 existing required skill placements**. | The shipped method corpus is specialized to Order's own repository; there is no valid assumption that all conditionals apply to an adopting project. |
| `src/core/agent-instructions.ts` `resolveInstructionMethod` matches a conditional only when both project and concern match. | For `pontivus-awb` with no concerns, these packaged conditionals do not match; required skills remain available. |
| Connected project `pontivus-awb` has a repository manifest bootstrap with `projectId = "pontivus-awb"` and no `[concerns.*]` in the inspected master revision. | No concern choices are expected until the project declares them. The UI must not manufacture concern IDs. This observation is not proof of the user's live installed configuration. |
| `ui/src/WorkflowsSettings.tsx` reads configured READY repositories/projects/manifest concerns, and labels retained nonmatching bindings inactive. | New project/concern selection is filtered correctly, but there is no first-class project-only conditional and the effective result is insufficiently clear. |
| `src/shell/agent-instructions-config.ts` prefers persisted local instruction bytes to newly shipped defaults. | Updating the packaged JSON alone cannot repair existing saved installations. |
| `ui/src/WorkItemWorkspace.tsx` currently composes a separate identity row and `WorkbenchAttention` generic Start banner; `WorkbenchRail` renders number, label and status in separate tracks; `DocumentWorkspace` adds another Work request heading/Git status/action. | Duplicate component ownership drives the excessive first-content position, not merely large padding. |
| Screenshot supplied by operator, 1914 × 946 px, WorkItem "Another uat". | Upper-chrome evidence; browser measurement still required. |
| Dialogue screenshot: proposed-outcome summary/three buttons/Cancel in a separate band, repeated Conversation/state labels and input. | `ActivityWorkspace.StageDecisionRegion`, `ActivityComposer`, `WorkbenchDialogue` split one interaction into stacked footer regions that crowd the transcript. |
| Activity screenshot: Activity/Attempt headings, two full-width Selectors above chronology, oversized Related material. | `RunEventTimeline` supplies two controls; `WorkbenchTimeline` presents them as a one-column grid; `PreSignoffStageWorkspace` and `WorkbenchDialogue` present related material. Refine existing owners, not event data. |
| CHANGE/DEFECT R1 kind-specific allowed outcomes admit `DISPROVEN`, `DUPLICATE`, `ALREADY_SATISFIED`; `stage-prompt.ts` offers them and `lifecycle.ts` maps non-CONFIRMED completions to COMPLETE. | Proven existing-authority defect, not a new product requirement. Human ACCEPT is already necessary, but the AI dismissal classification should not be a new terminal destination. Maintain legacy readability. |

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

### S3. Fixed shipped-default decision: no classification task

The inspected `resources/agent-instructions.json` has exactly **22 skills, 13 prompts, 22 assignments, 41 required placements and 231 conditional placements**. Every conditional names `projectId: "order"`; this **is** the real Project in the repository's own `pontivus-order.toml` and has the declared concerns `foundation`, `core`, `shell`, `daemon`, `ui`, `verification`. That Project may nevertheless be absent from a particular Order installation's configured READY Projects.

**Fixed classification of all 22 existing skill IDs:**

| Current applicability | Exact skill IDs | Mandatory disposition |
| --- | --- | --- |
| Existing globally required skill identities (11) | `architecture`, `engineering`, `moka/adversarial-tester`, `moka/bug-triage`, `moka/grill-me`, `moka/pr-tour`, `planning`, `qa`, `qc`, `requirements`, `research` | Preserve **each current assignment's exact required array**. Those placements already apply to any Project with zero concerns. `qc` also has three separate legitimate Order-only conditional placements. |
| Existing specialized/conditional skill identities (11) | `backend`, `devops`, `documentation`, `moka/agent-safety-audit`, `moka/legacy-testing`, `moka/model-check-design`, `moka/mutation-testing`, `moka/property-testing`, `moka/write-great-skill`, `ui-engineering`, `ux-design` | Preserve the existing exact Order concern bindings; make these same skills selectable as explicit project-only or exact manifest-concern bindings for a different READY Project. **No default bulk copy, wildcard or inferred relevance.** |

**Do not edit `resources/agent-instructions.json`.** The bug is selector expressivity, effective Settings presentation and safe installed adoption; it is not permission to re-author 231 reviewed placements or to call the Order Project nonexistent globally. Tests owned by S-01 assert the fixed 22/13/22/41/231 counts, both 11-ID sets, all Order conditional scopes, and the exact effective method sets for an Order concern, a different READY zero-concern Project, and that Project after an explicitly saved project-only binding.

### S4. Existing saved installations: exact, operator-approved retroactive adoption

**Existing owners:** the actual installed saved file is `join(runtime.stateRoot, "agent-instructions.json")`, read/written solely by `src/shell/agent-instructions-config.ts` (`readAgentInstructionsState`/`writeAgentInstructionsExpected`). The daemon already exposes `saveAgentInstructionsExpected` in `src/daemon/settings.ts`; the Settings browser already has `AgentInstructionsSettings.saveConfiguration`, GET/PUT and whole-document `expectedSha256`. **Reuse them**; no migration database, second settings writer or new endpoint if the existing PUT suffices.

- **I-01 installed acceptance (coordinator only):** after the updated 0.6.0 candidate is available, observe the actual installation's configured/READY Project IDs, manifest concerns, saved instruction SHA/configuration and the **unchanged packaged required baseline**. Absence of a saved file means shipped configuration is effective; persisted bytes override packaged defaults. Do not infer local state from GitHub, scan the installation with a sub-agent or auto-rewrite at startup.
- The installed schema has **no per-assignment default-versus-manual provenance**. S3 preserves the shipped baseline byte-for-byte; do not reconstruct old shipped baselines or infer authorship. Preserve saved selections by default and never silently retarget an `order` selector to another Project.
- In the existing Workflows Settings, show the exact **effective** required/project-only/concern matches and inactive saved `order` references for a selected configured READY Project. The operator selects explicit **assignment keys and skill IDs** for new project-only or valid concern bindings. Preview only these typed additions/changes against the complete saved configuration; empty selection changes nothing. Preserve saved references, skill bytes/IDs/origin, prompts and model overrides. No repository scanning or inferred specialist applicability.
- Use the exact actions **Review effective workflow skills** and **Apply selected project-skill bindings**, with before/after preview, Cancel and explicit confirmation. Save using the **existing** typed, serialized, expected-SHA whole-document PUT; no auto overwrite, hidden retry, manifest rewrite, provider replay or old Run mutation. Stale/busy/readback errors retain original bytes/draft; identical reapplication is a no-op.
- **Installed remediation is not complete after CI:** install/update the candidate in the **current user installation**, observe and record the real old saved SHA, perform the approved migration, restart/read back the actual installed state, and verify a **newly admitted real Project Run** has the correct retained skill binding and provider-visible instructions. If this installation cannot be accessed or the operator has not accepted the preview, report it as open UAT work rather than claiming retroactive completion.

**Exit:** Old installed instructions remain loadable with unchanged local customizations; new real-Project methods work after explicit adoption, and cancellation, concurrency conflict, restart, no-op reapply and unchanged historical bindings are proven.

### S5. Workflows Settings: precise selector, preview and adoption refinements

**One existing UI owner:** `ui/src/WorkflowsSettings.tsx` (`readyProjects`, `projectOptions`, `concernsFor`, `sameReference`, `validReference`, `referenceStatus`, `addConditional`, `applyConditional`, `missingConditional`, reference rows/addFields). Preserve its existing `WorkbenchForm`, `Selector`, `MarkdownEditor`, dirty/conflict guards, repository/project queries and `saveConfiguration`.

- The Project selector continues to show **real configured READY** Projects only; a missing Project must be shown as an installation readiness issue, never replaced with a fabricated value.
- In the same form, add a clear `Project` / `Project + concern` applicability choice: the former saves `{ skillId, projectId }` and **does not require/display** a Concern field; the latter saves `{ skillId, projectId, concernId }` using only that Project's validated manifest concerns. Reset an obsolete concern only on a relevant Project/mode change. Keep exact stable row identity and unchanged inactive references.
- For a READY Project without concerns, present: **"This project's manifest defines no concerns; project-scoped skills remain available."** Show project-only editing as valid, and concern-specific editing as unavailable without suggesting a phantom concern taxonomy.
- Reuse the same Settings configuration query and pure `resolveInstructionMethod` semantics for a selected connected Project/WorkItem where classification is known. Display **effective** required/project-only/concern-specific skills separately from **saved but inactive** Order-specific references and the existing fixed packaged required placements; never present inactive bindings as provider-applied.
- Integrate S4's exact selected-Project effective view and explicitly selected bindings preview into this existing guarded Save/Cancel flow. Do not create a fictitious shipped-default upgrade while S3 preserves the shipped bytes; no new Settings destination, HTTP shape, registry or second editor.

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

~~~text
ROW 1     Order > real Project > WorkItem title [Edit] | Context Archive | OpenCode Settings Theme
ROW 2     Ten canonical stage cells; currentness and direct stage action IN CELL
PRIMARY   Document body, or independent Dialogue transcript scrollport | compact Activity chronology
FOOTER    One eligible decision/status/Cancel row + one input/Send row (Dialogue only)
~~~

No additional identity, ready/banner, duplicated source heading, detached Start, permanent Git-state slab or empty attention region. Historical inspection is nonmutating.

**When there is no admitted outcome, do not show three large disabled decision buttons.** Show one concise pending state and only eligible direct actions, with Cancel in that **same** row. Keep exact human decision, required-input question, proposal consent, error and recovery visibly available when current. The composer retains its draft and processing continuity but not a repeated Conversation heading and several paragraphs restating current status.

The footer must remain a **real measured in-flow row** below the transcript scrollport. The final substantive message/evidence action remains fully visible at scroll end after resizing, polling, or browser zoom. No absolute-overlay or CSS-only concealment.

Activity uses one desktop header row containing Activity, Attempt, view and order selectors with explicit accessible names, not two stacked labeled full-width dropdowns. Retain all RunEvents, chronological order, live-edge anchoring and related-resource actions. Related material uses a compact bounded list; typography stays legible by reducing oversized padding, not substantive content.

### W1. Restore existing P3/P4/P6 authority in place

**Workbench P3:** Rewrite affected `docs/requirements/workbench.md` §§3.8, 5.2–5.6, 11–14, 17–18 for one toolbar/actionable rail, compact **nonoverlapping** Dialogue footer with one decision/Cancel row and input/Send row, a one-row Activity/Attempt/filter/order header, chronology-first supporting pane, transient success and persistent error. Preserve human questions/consent, transcript, history and source/Git actions.

**Human-led lifecycle P3:** Rewrite `docs/requirements/work-lifecycle.md` R1 and §2.2 and `docs/requirements/lifecycle-context.md` R1 decision boundary: negative factual Research findings are advice, not new CHANGE/DEFECT terminal workflow results. Human continues through lawful exact acceptance, requests revision/return or explicitly Archives using existing controls. In `docs/requirements/work-item-documents.md` §6, preserve every historical WorkItem schema pin and stored outcome; do not silently reinterpret old WorkItems or create a new kind/state.

**Architecture and contracts:** In `docs/architecture/workbench.md` §§4.11, 8.1–8.5 and `docs/architecture/workbench-theme.md` §§8.2/10, assign the existing Astryx ChatLayout/footer, WorkbenchTimeline and related-material layout/scroll ownership and fix the nine-column illustration (ten actual stages). `docs/contracts/canonical-contracts.md` distinguishes **legacy stored/accepted outcome evidence** from prospective new provider projection, StageDecision ACCEPT and settlement admission. Keep all previously committed human decisions and original lineage; new illegal terminal admissions refuse. Preserve instruction-config corrections from §S.

**Exit:** Current governing owners agree on operator-only stage authority, compact upper/lower Workbench geometry, and faithful historical reads. Rewrite superseded passages at their owners; do not append new competing standards.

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
- Render a **document-local, 4-second non-layout-shifting success toast** (`role="status"`, `aria-live="polite"`) on an accepted source Save, cleared on a new save/navigation. Use existing React state and `theme.css`, not a new notification framework. Keep stale/conflict, blockers, command failures and review consent visibly attached to the owning material, never toast-only.
- Apply duplicate-identity removal selectively across the ten step renderers without changing their content, metadata, Run history, typed command inputs or workflow semantics.

**Exit:** The source body is dominant directly beneath the two chrome rows; no repeated Work request heading, standalone Git-state strip or generic Start banner, with all actual editing and Git effects preserved.

### W5. Measured full-viewport geometry and accessibility

Use existing toolbar/rail/document and Astryx ChatLayout/Timeline through their current owners, plus the single `ui/src/theme.css` stylesheet. Measure real DOM bounds at 1914×946 in comparable screenshot-era and corrected states:

| Region | Required result |
| --- | --- |
| Single combined top toolbar | **40–44 px** |
| Ten-cell rail | **44–56 px** |
| Additional upper identity/status/action bands | **0 px** |
| First substantive Work request section | **≤160 px** from viewport top |
| Total top chrome | At least **2× reduction** from before-state |
| Dialogue footer without actual persistent blocker | **≤110 px** AND **≤50%** of screenshot-era measured height; maximum two compact control rows |
| Dialogue footer with current eligible decision | **≤140 px**, except genuinely expanded question/conflict/error |
| Transcript scrollport | Last complete message and action above footer at scroll end; no overlapping rectangles at 100%, 125% and 200% zoom |
| Wide Activity header | One inline row with Activity, Attempt, view and sort, **≤52 px** |
| Chronology versus Related material | Chronology takes remaining height; resources use bounded intrinsic height, **not** a fixed third of the pane |

Also measure 1366×768, 1024×768, 768×900 and 390×844. Narrow filter choices may horizontally scroll or use one bounded menu; never stack two large permanent selects. Keep accessible hit areas, labels, 12–14px readable supporting type, normal readable body text, focus, keyboard, Light/Dark/System, unsent draft, current required input, evidence actions, chronology anchoring and source/Git failure visibility. The footer must not overlap content even when native ChatLayout sizing changes asynchronously.

**Exit:** Measured geometry and actual browser scroll/decision proof pass together, not a screenshot-only cosmetic comparison.

## 5. Coordinator-optimized execution: no exploratory sub-agent tasks

### 5.1 Coordinator protocol (binding)

The **coordinator** owns branch custody, decisions, sequencing, dispatch, diff auditing, integration, full CI and installed acceptance. Before dispatch: pin `release/v0.6.0` HEAD, read `AGENTS.md`, and resolve §1's P1–P6 authority **once**. The December 9 scope-specific implementation exception **does not** waive authority alignment for these new settings/UX requirements. D-01 edits canonical owners first. No sub-agent is delegated investigative classification, architecture research, file discovery, general code review, debugging or installation access; reading its *named file* to apply an exact unique-anchor edit is expected.

**Prompt format sent separately for every task (do not give agents the whole plan):**

> Implement **[TASK ID]** on pinned Order `release/v0.6.0` commit **[SHA]**. Read only **[listed source files]** and this exact task/authority excerpt. Write only **[write allowlist]**. Make **[listed edits]**, retain **[listed invariants]**, and run **[listed tests]**. Return changed paths/diff, command results and the exact remaining failing criterion (or NONE). Do **not** investigate, redesign, infer applicability, add DTOs/state owners/dependencies, change unrelated files, delegate, commit, push or inspect the live installation.

**Single-writer rule:** sub-agents work in detached patches. No two agents write the same file in parallel. Only coordinator stages coordinated Git blobs/trees, audits exact changed files + blob contents, commits, and advances the existing branch with non-force expected-head update; no new branch, PR, master edit or temporary verifier in the final tree. Batch integrated waves rather than per-file CI pushes. On failure, route **the exact failed assertion/log** to its file owner with an explicit required correction, never "investigate the failure". Require one whole-candidate typecheck and normal CI at the final SHA.

### 5.2 Closed task packets

**D-01 — Canonical owner corrections; restore original human-led authority.**
**Write only:** `docs/requirements/project-governance-integration.md`, `docs/architecture/technical-architecture.md`, `docs/contracts/canonical-contracts.md`, `docs/architecture/opencode-integration.md`, `docs/requirements/workbench.md`, `docs/architecture/workbench.md`, `docs/architecture/workbench-theme.md`, `docs/requirements/work-lifecycle.md`, `docs/requirements/lifecycle-context.md`, `docs/requirements/work-item-documents.md`.
**Edits:** Rewrite existing passages to implement exact §S1 and §W1 decisions: global/project/concern instruction selectors, ten-stage actionable rail and single app toolbar, compact two-row Dialogue footer with independent transcript scroll, one-line Activity selection and compact related materials. Correct the **existing** operator-owned lifecycle guarantee: agent-authored Research evidence cannot decide that CHANGE/DEFECT WorkItems must end as DISPROVEN/DUPLICATE/ALREADY_SATISFIED on a new Run. Retain historical schema pins/RunEvents/WorkOutcomes and preexisting human acceptance; preserve human decision/conformance, current Investigation/Audit termination and existing Archive operation. Correct old three-row/inspection-only, oversized footer, nine-column illustration and terminal negative R1 passages **in place**. Do not append a competing authority or alter unrelated sections.
**Gate:** coordinator audits all **ten** changed documents together, exact blob bytes, reference consistency, historical protections and full candidate diff; commit before implementation sub-agents.

**H-01 — Repair the existing human-led R1 admission defect (not a new feature).**
**Write only:** `src/core/work-item-source.ts`, `src/core/stage-admission.ts`, `src/daemon/stage-prompt.ts`, `src/daemon/stage-settlement.ts`, `tests/daemon-lifecycle-scenarios.ts`, `tests/daemon-lifecycle.test.ts`.
**Edits:** Preserve the schema-pinned `allowedR1CompletionsForSchema` for **historical validation and old accepted-lineage continuation**. Beside that exact owner, add one pure `prospectiveR1CompletionsForSchema` for new R1 admissions: CHANGE/DEFECT yield **only `CONFIRMED`** as a nonterminal/forward completion; INVESTIGATION/AUDIT keep their current human-accepted terminal sets. Consume the same new predicate in `stagePrompt` and `stageCompletionOutcomes` (the provider's typed projection) and in the fresh `stageDecisionIsAdmitted` ACCEPT gate; in `stage-settlement` reject newly produced or newly accepted negative CHANGE/DEFECT terminal completion before conforming/mutating WorkItem state. The R1 prompt must say factual negative findings are evidence for **human** review, not instructions to terminate, skip implementation or auto-archive. Previously recorded exact human acceptance from an earlier version remains replayable under its original pinned lineage and historical allowed set; never rewrite or discard prior RunEvents, WorkOutcomes or published schema IDs. Leave existing `evaluateStageCompletion`, source/Git custody and human Archive command in place. Reject any new machine-proposed negative terminal R1 path; the human can continue on conformant accepted output, revise or explicitly Archive.
**Tests:** Change/Defect v1/v2 new provider projection excludes DISPROVEN/DUPLICATE/ALREADY_SATISFIED; new negative ACCEPT/terminal completion refuses without stage/status/source changes; provider text or completion alone never advances; positive accepted current R1 + conformance proceeds to R2; old negative records and previously accepted lineage still parse/settle lawfully; Investigation/Audit outcomes remain human-gated and unchanged. Use the existing daemon lifecycle scenario harness, no new test runner.
**Gate:** `node node_modules/vitest/vitest.mjs run tests/daemon-lifecycle.test.ts --no-file-parallelism --maxWorkers=1` and `bun run tsc --noEmit`. **Dependency:** D-01; writes are disjoint from S-01 and W-01.

**S-01 — Pure strict selector and retained method.**
**Write only:** `src/core/contracts.ts`, `src/core/agent-instructions.ts`, `tests/agent-instructions.test.ts`.
**Edits:** `InstructionConditionalSchema` strict existing triple/new pair; `refineInstructionConfig` mode-aware duplicate keys. `InstructionMethodSchema.skills[].matches` accept new pair and unchanged old triple. `resolveInstructionMethod`: required first; conditional pair by exact Project, triple by exact Project+concern; deterministic order, dedup by skill ID, correct match provenance. Preserve old Run/binding bytes and hashes; do not edit packaged JSON. Add S3 fixed 22/13/22/41/231 and 11/11 skill-ID assertions plus actual/missing Project, no concerns, correct/wrong concern, duplicate and legacy binding tests.
**Gate:** `node node_modules/vitest/vitest.mjs run tests/agent-instructions.test.ts --no-file-parallelism --maxWorkers=1`; `bun run tsc --noEmit`. **Dependency:** D-01.

**S-02 — Daemon selector admission, existing persistence.**
**Write only:** `src/daemon/settings.ts`, `tests/daemon-settings.test.ts`, `tests/daemon-settings-scenarios.ts`.
**Edits:** `validateInstructionSelectors` retains exact unchanged saved pair/triple IDs, admits **new pair** only for exact configured READY Project, admits **new triple** only with that Project's manifest concern, rejects absent/unready/foreign references. Preserve existing `saveAgentInstructionsExpected`, serialized settings mutation, current-state expected SHA, model and shell writer. Tests: no-concern READY pair success, invalid Project/concern refusal, retained inactive Old Order triple, two projects, restart and stale PUT.
**Gate:** `node node_modules/vitest/vitest.mjs run tests/daemon-settings.test.ts --no-file-parallelism --maxWorkers=1`; `bun run tsc --noEmit`. **Dependency:** S-01.

**S-03 — Existing Workflows Settings and retroactive-selection UI.**
**Write only:** `ui/src/WorkflowsSettings.tsx`.
**Edits:** Use existing `readyProjects`, `concernsFor`, `WorkbenchForm`, `Selector`, queries and `AgentInstructionsSettings.saveConfiguration`. Add Project-only vs Project+concern mode to existing add/edit controls, using strict pair/triple; update `sameReference`, `validReference`, `referenceStatus`, `addConditional`, `applyConditional`, `missingConditional` and row keys. No Concern field for a Project-only selector; with empty manifest concerns show S5's explanatory sentence, not a false select. Show selected READY Project's **effective** required/project/concern bindings and its inactive saved Order references. Add **Review effective workflow skills** and **Apply selected project-skill bindings**: exact operator-selected assignment/skill/mode, no-op default, typed before/after preview, Cancel, confirmed existing expected-SHA save/readback, unrelated bytes/settings retained. No new HTTP route, registry or bulk guessed migration.
**Gate:** `bun run tsc --noEmit`, with rendered tests owned by V-01. **Dependency:** S-02.

**W-01 — Existing toolbar/identity shell.**
**Write only:** `ui/src/app.tsx`, `ui/src/primitives/WorkbenchToolbar.tsx`, `ui/src/WorkItemIdentityRow.tsx`, `ui/src/primitives/WorkbenchWorkItemShell.tsx`.
**Edits:** Keep `WorkbenchAppShell.topNav`, existing `WorkbenchToolbar` global controls and WorkItem identity editor/action subtree, `WorkbenchWorkItemShell.Layout`/Context Drawer. Add a stable route-scoped **portal target inside the existing destination breadcrumb position**, replacing rather than duplicating plain WorkItem title when populated. Retain title/Context/Archive exact controls owned by mounted `WorkItemWorkspace`; remove the now-redundant `identity` slot only from `WorkbenchWorkItemShell`. Queue/Settings unchanged. Return the exact portal target identity for W-02. **Do not edit `WorkItemWorkspace.tsx`.**
**Gate:** integrated typecheck **after W-02** (temporary shell caller mismatch is expected before handoff). **Dependency:** D-01.

**W-02 — Actionable existing rail and WorkItem command owner.**
**Write only:** `ui/src/WorkItemWorkspace.tsx`, `ui/src/WorkflowRail.tsx`, `ui/src/primitives/WorkbenchRail.tsx`.
**Edits:** Portal existing `identity` title/Context/Archive controls into W-01 target, omit shell identity prop. Keep `deriveWorkflowRail`, `railItems`, `canStart`, `canRetry`, `canResume`, `canReconcile`, their dirty/currentness/pending guards and **existing mutation handlers**. Attach eligible direct command to exact step cell. In IDEA, **Research cell itself** executes Start Research while Work request remains CURRENT until daemon acceptance. Current step cell owns eligible Retry/Resume/Reconcile and status; complex consent/human input/approval stays in content. Actionable cell has primary command hit target and, if needed, subordinate **sibling** inspect target within the same cell, no nested buttons or historical mutation. Suppress duplicate generic `currentOwnerAction`/ready banners in every existing consumer; preserve real blocker, required input, independent-attempt, historical return and error material.
**Gate:** `bun run tsc --noEmit`; V-01 browser tests. **Dependency:** W-01.

**W-03 — Existing source editor and Git control consolidation.**
**Write only:** `ui/src/DocumentWorkspace.tsx`, `ui/src/primitives/WorkbenchDocument.tsx`.
**Edits:** Permit source-document instance to omit redundant Work request header/description/Git-status slab, not all lifecycle headers; preserve canonical Markdown bytes/headings. Reuse `MarkdownEditor.toolbarAccessory` for existing `DocumentationGitAction`; preserve its existing explicit `DocumentationGitReview` and persistent error `DocumentationGitFeedback`. Accepted Save emits document-local four-second accessible overlay success toast; preserve dirty/conflict/Save/Cancel and source-vs-Git difference. **No edits to** `MarkdownEditor.tsx`, `documentation-git.tsx`, Git/HTTP/source parsers.
**Gate:** `bun run tsc --noEmit`; V-01 browser tests. **Dependency:** D-01.

**W-05 — Compact the current Dialogue decision, composer and footer, with original owners.**
**Write only:** `ui/src/ActivityWorkspace.tsx`, `ui/src/ActivityComposer.tsx`, `ui/src/primitives/WorkbenchDialogue.tsx`.
**Edits:** Keep `StageDecisionRegion`'s exact human ACCEPT, Request revision, Return, currentness/error and required-input protections. When no admissible proposal exists, replace the stacked summary + three **disabled** buttons with one concise status; only show eligible direct decision controls. Compose existing `Cancel current activity` beside eligible stage controls within **one** state/action row instead of an additional button band. In `ActivityComposer`, keep TextInput+Send, unsent drafts, request identity and disabled processing continuity but remove duplicate Conversation headings and multi-line boilerplate; one concise status may remain, with exact question/error always accessible. In `WorkbenchDialogue`, reuse Astryx `ChatLayout` and its composer slot to give the transcript its own flex/grid scrollable region and footer a **real in-flow nonoverlapping row**; don't add a separate chat framework, hidden second scroll owner or copied stage policy. W-04 alone edits CSS.
**Gate:** `bun run tsc --noEmit`; V-01 validates accepted/rejected controls, focus, draft retention, last-message visibility. **Dependency:** D-01.

**W-06 — Activity sidebar density, retaining the current chronology and resources.**
**Write only:** `ui/src/RunEventTimeline.tsx`, `ui/src/primitives/WorkbenchTimeline.tsx`, `ui/src/PreSignoffStageWorkspace.tsx`.
**Edits:** Preserve `chronologyRunEvents`, the exact Run's event chronology, attempt identity, filter/order selection, event actions and `WorkbenchTimeline`'s live-edge/anchor semantics. Render Activity, Attempt, view and order in **one compact desktop toolbar row**; replace the two full-width stacked labeled `WorkbenchChoiceField` dropdowns in the timeline header with compact pinned Astryx `Selector` controls, preserving explicit accessible names and options. Medium/narrow uses one bounded toolbar/overflow line, not two tall selector rows. Retain readable event row text and timestamps while reducing wasted vertical gaps. In `PreSignoffStageWorkspace` compact the **single-item** `dialogueSupport` into existing `WorkbenchResourceList` (same semantic action, not a duplicated oversized `WorkbenchSectionHeader`). Keep Research document, Attempt and Work request links, no second data owner. W-04 alone adjusts CSS.
**Gate:** `bun run tsc --noEmit`; V-01 validates accessible controls, event count, order/filter, anchor stability, related resource action and measured height. **Dependency:** W-02 integrated, avoiding same-file ownership.

**W-04 — One stylesheet owner for whole-screen density and scroll custody.**
**Write only:** `ui/src/theme.css`.
**Edits:** Narrowly refine existing toolbar/rail/source selectors and `.order-workbench-dialogue*`, `.order-activity-workflow-state`, `.order-activity-composer*`, `.order-workbench-timeline-*`, `.order-workbench-dialogue-related` and breakpoint rules. Keep top toolbar 40–44px, rail 44–56px, first substantive document ≤160px. Give the ChatLayout transcript a measured `minmax(0,1fr)` scrollable row and footer its own in-flow row; do not use an overlay or allow content under it. Footer ≤110px and ≤50% of before measurement for normal mode, ≤140px for current decision except expanded real blocker; compact Cancel/actions in the first row and input/Send in the second. Activity header one line ≤52px, no stacked full-width selectors; related materials intrinsic/bounded, chronology takes remaining available height rather than fixed-percent competition. Preserve 12–14px supporting type and readable body text, hit targets, scroll anchoring, responsive three widths, 100/125/200% zoom, Light/Dark/System, W-03 toast and genuine failure/consent states. Delete obsolete selectors only if unused; no new design system.
**Gate:** `bun run format:check`, `bun run lint`, `bun run tsc --noEmit`. V-01 measures actual DOM. **Dependency:** W-02 + W-03 + W-05 + W-06 merged.

**V-01 — Permanent human-authority, full-screen UI and instruction integration tests.**
**Write only:** `tests/workbench-browser.test.ts`, `tests/daemon-authority.test.ts`. H-01 exclusively owns the existing `tests/daemon-lifecycle-scenarios.ts`/`.test.ts`; S-01/S-02 retain their instruction test ownership.
**Edits:** Extend existing Chromium browser scenarios and daemon admission harness, without rebuilding fixtures. Verify one top toolbar/actionable rail, Work request body, title edit/Context/Archive, exact Research-cell Start and no historical mutation, source Save versus explicit Git consent, no extra title/action/Git slab. **Dialogue:** no inert three-button decision row when no outcome; exact eligible human decisions and Cancel on one compact row; status/composer/Send compact, retained required question, failure, focus and unsent drafts, full last message above real footer after scroll to bottom, polling, viewport changes and 100/125/200% zoom. **Activity:** one compact inline title/Attempt/filter/order, actual events available and filtered/sorted, chronology anchor/live edge, related material exact links. Measure §W5 boxes at 1914×946, 1366×768, 1024×768, 768×900, 390×844 in Light/Dark/System; assert <=110/140px footer targets, <=52px Activity header, transcript never obscured. **Human-led:** new Change/Defect negative R1 verdict, whether freeform or typed, never causes new terminal WorkOutcome; exact human ACCEPT of conformant permitted R1 is necessary; preserve existing recorded human consent, older histories and Investigation/Audit. Retain exact new no-concern Project method and saved skill binding proof.
**Gate:** `node node_modules/vitest/vitest.mjs run tests/daemon-lifecycle.test.ts tests/agent-instructions.test.ts tests/daemon-settings.test.ts tests/daemon-authority.test.ts tests/workbench-browser.test.ts --no-file-parallelism --maxWorkers=1`; coordinator runs exact normal `.github/workflows/ci.yml` including `bun ci`, format/lint/typecheck, Chromium, `bun tests/run-required-gate.ts`, Vite build, `bun scripts/package-release.ts`, SHA-256 and mandatory pinned productive OpenCode/Drive cases. Mocks do not certify true stage authority.
**Dependency:** H-01 and all S/W source work through W-04 merged.

**I-01 — Current installed-environment acceptance, coordinator ONLY.**
**Git write allowlist:** none. On the **actual running Order installation**, read exact READY Projects/manifest concerns and pre-change `agent-instructions.json` SHA, preview a selected real Project/assignment/skill addition, obtain explicit operator confirmation, save through existing Settings expected-SHA API, restart/read back new SHA, and admit one **new actual Run** proving effective retained methods/provider-facing content. Confirm old Run bindings unchanged. No direct live file mutation, automatic Project manifest rewrite or Git source-only substitution. If runtime access or operator consent is unavailable, record **BLOCKED: installed remediation unverified**, not UAT ready.

### 5.3 Coordinator dispatch graph and checkpoints

| Wave | Parallel slots, disjoint write owners | Coordinator gate |
| --- | --- | --- |
| **A** | D-01 alone | Ten **existing** canonical authorities corrected for human-led R1 and both upper/lower Workbench geometry; audit/commit. |
| **B** | H-01 + S-01 + W-01 + W-03 + W-05 in parallel | Five disjoint source/test write sets; return precise patches, no investigation. |
| **C** | S-02 (after S-01) + W-02 (after W-01) in parallel | Daemon selection and exact rail command consumers integrated, typechecked. |
| **D** | S-03 (after S-02) + W-06 (after W-02) in parallel | Settings and Activity/Related resource composition integrated with no shared write files. |
| **E** | W-04 alone | One stylesheet owner consolidates full-screen geometry after React integration. |
| **F** | V-01 alone | Permanent lifecycle/browser/skill proof, complete exact-commit CI, productive and packager gates. |
| **G** | I-01 coordinator only | Actual installed reconciliation proved or explicitly BLOCKED, never fabricated UAT PASS. |

**Agent output:** task ID, changed path(s), exact diff, test commands/observed outcomes and one precisely named failing acceptance (or NONE). Only coordinator owns branch Git changes and the combined human-authority/final UAT assessment; task agents do not investigate or redesign.

## 6. Mandatory UAT evidence and negative matrix

**S-UAT-01:** Start an ordinary newly created WorkItem in READY `pontivus-awb` with no defined concerns. Confirm that the Workflows Settings Project chooser includes `pontivus-awb`, that Concern has no invented options, and that current workflow assignment resolves a meaningful global baseline. Start the Run and inspect its retained bound methods and actual provider-facing instructions.

**S-UAT-02:** Bind one skill to `pontivus-awb` Project scope with no Concern, save exact expected hash, restart daemon, and prove a subsequent Run receives it while another Project does not. Bind a separate skill to a real manifest concern and prove WorkItem/task classification controls its admission.

**S-UAT-03:** An existing saved `agent-instructions.json` loads unchanged under the same shipped baseline. On a READY Project, the operator selects a specific specialist skill and assignment for a project-only binding, previews the exact change, cancels with unchanged bytes or explicitly approves expected-SHA save. Prove restart, local data retention, old Run immutability, repeat no-op and stale refusal. Perform I-01 on the actual current installation (record pre/post SHA and new provider-visible Run), otherwise mark installed UAT BLOCKED.

**W-UAT-01:** At IDEA, assert exactly two persistent rows, 10 rail cells, and the next **Research cell** is the only Start Research action; Work request remains CURRENT and Research UNREACHED until accepted command. Hit the Research cell with mouse/keyboard and verify precisely one daemon Start, then correct current/reached projection. Inspect Work request/history without Start.

**W-UAT-02:** Across R1/R2/DESIGN/PLAN/R3 blocked/processing/proposal/retry/reconcile states, action remains in exact stage cell when it is a safe direct command; evidence-dependent approval decisions remain owned by their content. Stale observations and pending mutation do not allow duplicates, foreign commands or premature advancement.

**W-UAT-03:** Title Edit/Save/Cancel and Context/Archive operate in the one header, retain expected hash/conflict/confirmation, and do not mount an identity row. All global links and theme controls remain reachable. Dirty-buffer route protection survives keyboard navigation and breakpoint/theme transitions.

**W-UAT-04:** In Work request, confirm no repeated "Work request", no "Canonical human-authored work definition", no duplicate WorkItem title, no generic ready banner, and no standalone Git-status row. Preserve **identical canonical source Markdown bytes** while removing duplicate presentation. Editing and explicit Git review/commit remain distinct and working; transient success feedback is nonblocking, while unresolved errors remain attached.

**W-UAT-05:** Use browser bounding boxes at 1914 × 946, 1366 × 768, 1024 × 768, 768 × 900 and 390 × 844; report exact toolbar, rail and first-content coordinates. Assert reference desktop budgets in W5. Test Light/Dark/System, zoom, keyboard/screenreader labels, overflow, focus restoration, and no unsupported duplicate navigation bars.

**H-UAT-01:** An AI's new R1 negative verdict cannot terminate a CHANGE/DEFECT WorkItem: new provider projection, admission, ACCEPT and settlement reject DISPROVEN/DUPLICATE/ALREADY_SATISFIED as new closure directions; no new terminal status or synthetic Archive. Only exact human-accepted lawful progress changes stage; historical negative records/recorded human consent remain valid, and Investigation/Audit retain their original human-gated endings.

**H-UAT-02:** Across R1, R2, DESIGN, PLAN, R3 and Approval, provider completion/proposal or an AI-originated recommendation alone never promotes or returns the WorkItem, overrides human intent or signs work. Exact current operator acceptance/return/sign-off remains the sole governing trigger; already authorized internal conformance and automatic post-acceptance successor entry remain lawful. Preserve Run/WorkItem history at rejection.

**W-UAT-06:** Dialogue shows no big disabled decision strip before a proposal, Cancel shares one compact action row, composer/Send is one line, normal footer ≤110px and ≤50% before-state, and last full transcript message remains above footer at scroll end under polling, zoom and focus. Activity has a ≤52px one-line heading/Attempt/view/order, full accessible event chronology and compact Related material, under all §W5 viewports.

**V-UAT-06:** Run real integrated daemon HTTP/persistence/browser tests for Settings save, exact instruction selection, stage Start, Run binding, human-led Research admission, full Dialogue/Activity interactions and source/Git custody; rerun impacted installation/upgrade tests and existing required scenario inventory. Proof may reuse existing tests when they assert the actual new behavior, but do not weaken or rename old requirements just to produce green. Productive provider cases use the pinned runtime/Drive/Chromium boundary where required; simulated browser network responses alone are insufficient.

**V-UAT-07:** Before calling **UAT ready**, require: canonical authority amended; S and W worksets implemented; all above proofs passing on the **same exact commit**; normal format/lint/TypeScript/build/release archive gates passing; no temporary verification workflows in candidate tree; no open critical issue, waived test or unexplained installed-provider failure. **UAT ready** permits human acceptance testing; it is not itself installed UAT PASS, public release certification, PR merge or tag permission.

## 7. Defect routing and prohibited shortcuts

- If the Project picker is empty because **no READY configured project exists**, show that exact readiness blocker; do not manufacture a project or bind to a different repository.
- If a Project is READY but has no concerns, Project-only method selection must still work. Do not require an optional concern to operate the entire Skills feature.
- If existing saved settings contain `order` conditionals inactive in the user's configured Projects, do not silently overwrite or retarget them. Show the exact saved-versus-effective difference and require explicit selected-binding preview/consent.
- If the workflow rail shows Start on an unreached stage, that is a **command affordance**, not forged reach history. Only an exact human-admitted command authorizes it; an agent's negative Research finding never supplies new terminal authority.
- If a critical failure needs sustained human attention, show it in the actual owning material; "toast-only" does not satisfy error/consent/custody visibility. Footer density must not conceal a human decision or clip the last transcript message.
- If moving toolbar ownership would create a second title mutation owner or copied workflow state, recompose the existing shared shell/components instead. Do not add an independent header state mirror.
- If a provider/CI/installed proof fails, fix the identified source owner and rerun invalidated evidence, not the test oracle without proving its obsolescence.
- The existing December 9 plan's incomplete certification and any current temporary GitHub Actions scaffolding are separate closure obligations; clean them before candidate UAT disposition, do not claim inherited success.

**Definition of done:** A READY Project without manifest concerns already receives all applicable globally required placements and can explicitly bind specialist skills by exact Project, without retargeting Order's 231 conditionals. The UI has one shared toolbar, one actionable ten-cell rail and immediately useful document content. Permanent CI and installed acceptance must both pass; the source branch alone cannot close I-01.
