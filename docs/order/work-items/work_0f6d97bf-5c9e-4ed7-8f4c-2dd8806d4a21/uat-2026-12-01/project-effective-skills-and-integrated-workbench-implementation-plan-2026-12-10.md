# Order 0.6.0 — Project-effective skills and compact Workbench remediation plan

**Date:** 2026-12-10  
**Disposition:** Implementation-ready, operator-authorized UAT remediation; not a UAT PASS or release certificate.  
**Delivery:** Existing `release/v0.6.0` branch and existing PR #96 only. No release tag, master update, version bump, automatic project-manifest rewrite or automatic modification of a live user installation.  
**Scope:** (S) effective workflow skills for configured Projects without required concerns and safe operator-approved Settings adoption; (W) shared toolbar/actionable rail and compact Dialogue/Activity composition. The human-led Change/Defect R1 authority correction is already committed and targeted-regression-tested; preserve it as an integration invariant, not another implementation workstream.
**Relation to predecessor work:** The December 1 UAT WorkItem and December 9 closure plan retain their original scope and unfinished certification. This December 10 S/W delta consumes December 9's canonical command-admission and browser integration interfaces at the exact overlapping owners; it does not redeclare that work complete, duplicate its implementation, revise its separate dispatch limits or rewrite historical evidence.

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

**H — Preserved human-led authority (already corrected).** On this branch, `6bdf907` corrected the governing R1 lifecycle and subsequent implementation/testing commits established prospective `CONFIRMED`-only Change/Defect Research outcomes, provider-output refusal and `stageDecisionIsAdmitted` refusal of new negative ACCEPT. Retained `allowedR1CompletionsForSchema` and `evaluateStageCompletion` still read historical evidence; Investigation/Audit human-gated completion remains valid. Targeted regression proof passed in Actions #48442543315; full PR verification is a separate open requirement. Do not dispatch another lifecycle correction.

**Scope limits.** Deliver only the S/W delta. Preserve committed human-led R1 policy, historical terminal values and accepted Run lineage, explicit Archive, existing lifecycle state machine, source/Git custody, recovery, installed-provider authority, model selection, project taxonomy, authored source and saved settings. AI Research findings remain evidence; the operator retains acceptance, continuation and discontinuation authority. No new R1 task, admission predicate, terminal route, DTO, state store, controller, replacement Chat framework or registry.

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
| New CHANGE/DEFECT R1 admission uses `prospectiveR1CompletionsForSchema`, `stagePrompt`/`stageCompletionOutcomes` and `stageDecisionIsAdmitted`; stored R1 readers retain historical outcomes. | Corrected, tested baseline: negative AI Research findings cannot become newly accepted terminal outcomes. `evaluateStageCompletion` retains historical behavior; do not change it or rewrite R1 documentation again. |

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
6. Each new Run binds the **resolved** exact methods/model/prompts/skill content and selection reason at admission; preexisting Run bindings are immutable. Changes to settings affect only subsequent admissions under existing lifecycle law. The pure method-applicability selection at the existing instruction-resolution owner is shared by production binding and Settings preview: without a WorkItem's exact concern set, only required/project-only skills are definitively effective; concern-scoped references are merely eligible.

### S1. Authoritative specification alignment

**Edit existing owners:** project governance integration §11, technical architecture §10 and Settings concern, installation/readiness §§3/9 (retention, explicit operator action and update recovery), OpenCode integration's effective-instruction boundary, and P6 canonical contracts for the strict two-mode selector. Distinguish project-level scope from actual manifest concern IDs and a Project-level applicable preview from WorkItem-exact effective selection. Preserve authority/context resolution and optional manifest `concerns`; rewrite existing owning clauses, not a second specification.

**Exit:** All owners agree that a configured Project without concerns can obtain useful globally required/project-scoped workflow methodology, while only actual manifest concerns authorize concern-scoped bindings.

### S2. Strict canonical selector shape and pure method resolution

**Exact existing owners:** `src/core/contracts.ts` (`InstructionConditionalSchema`, `refineInstructionConfig`, `InstructionMethodSchema`), `src/core/agent-instructions.ts` (`resolveInstructionMethod`), `src/daemon/settings.ts` (`validateInstructionSelectors`). The shell configuration owner remains the same; no new storage owner is permitted.

- Extend the existing strict `InstructionConditionalSchema` to the exact concern triple `{ skillId, projectId, concernId }` and project pair `{ skillId, projectId }` without optional-empty `concernId`. Make `refineInstructionConfig` compare full tagged identities for both modes. Old v1/v2 saved configuration bytes remain readable unchanged by the updated runtime; new pair-containing saves are admitted only by the updated runtime. An older binary cannot be promised to read the widened strict shape: preserve the pre-change saved configuration for explicitly authorized restore if a later downgrade is attempted, rather than silently dropping bindings, rewriting old configurations or adding a second compatibility reader. Keep all assignment/prompt/skill IDs and the existing single saved-file owner.
- Update the **retained evidence contract**: `InstructionMethodSchema.skills[].matches` currently requires both projectId and concernId. It must also accept a project-only `{ projectId }` match while retaining old exact `{ projectId, concernId }` evidence. New bindings must distinguish why a skill was selected. Existing Run/binding bytes and their hashes are never rewritten or reinterpreted.
- In `src/core/agent-instructions.ts`, factor one pure applicability selection over the existing assignment, exact `projectId` and resolved `concernIds`; `resolveInstructionMethod` and Settings consume that same selection, not independent matching rules. Use existing typed assignment/conditional/method carriers: required first, then exact project pairs, then applicable exact concern triples, deduplicate by skill ID with deterministic order and correct match provenance. For Project-only preview with unknown WorkItem concerns, expose only definitely effective required/project matches; separately label concern references eligible/inactive and never assert provider application. Do not add another canonical schema, view DTO or generic resolver.
- In daemon `validateInstructionSelectors`, compare the **exact old/new identities**: a newly introduced project-only selector needs a configured READY Project; a newly introduced concern selector additionally needs that Project's exact manifest concern. Unchanged inactive selectors remain retained without being rehomed. Browser add/edit/equality and list keys follow the same two-mode identity.

**Exit:** Full kind/stage/role/QA, READY no-concern Project, known/unknown WorkItem concern sets, two-Project isolation, duplicate pair/triple identity, old v1/v2 config-readback, new-write older-runtime incompatibility/recovery disclosure and immutable retained-Run tests pass.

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
- In Workflows Settings, show genuinely effective required/project-only skills for the selected READY Project and separately identify eligible concern-scoped references. Show exact concern-scoped effectiveness only when a selected WorkItem/task supplies a resolved canonical concern set; use the same pure selection owner as production binding. Mark inactive saved `order` references as inactive, never provider-applied. The operator chooses exact assignment keys, skill IDs and scope mode; preview only those typed changes against the entire saved configuration. Empty selection is a no-op. Retain skill bytes/IDs/origin, prompts, models and unrelated saved references.
- Use the exact actions **Review effective workflow skills** and **Apply selected project-skill bindings**, with before/after preview, Cancel and explicit confirmation. Save using the **existing** typed, serialized, expected-SHA whole-document PUT; no auto overwrite, hidden retry, manifest rewrite, provider replay or old Run mutation. Stale/busy/readback errors retain original bytes/draft; identical reapplication is a no-op.
- **Installed remediation is not complete after CI:** Installation/update of the candidate on the actual running Order environment requires separate explicit operator authorization; a source commit is not authorization to mutate that installation. After authorized update, observe old saved SHA/configuration and real READY Projects, obtain separate confirmation of the exact Settings binding preview, use the existing expected-SHA save and prove restart/readback plus a new real Project Run with provider-visible skill text. If installation access, update authorization or binding consent is absent, record **BLOCKED: installed remediation unverified**; never infer UAT acceptance from CI or modify a live installation automatically.

**Exit:** Old installed instructions remain loadable with unchanged local customizations; new real-Project methods work after explicit adoption, and cancellation, concurrency conflict, restart, no-op reapply and unchanged historical bindings are proven.

### S5. Workflows Settings: precise selector, preview and adoption refinements

**One existing UI owner:** `ui/src/WorkflowsSettings.tsx` (`readyProjects`, `projectOptions`, `concernsFor`, `sameReference`, `validReference`, `referenceStatus`, `addConditional`, `applyConditional`, `missingConditional`, reference rows/addFields). Preserve its existing `WorkbenchForm`, `Selector`, `MarkdownEditor`, dirty/conflict guards, repository/project queries and `saveConfiguration`.

- The Project selector continues to show **real configured READY** Projects only; a missing Project must be shown as an installation readiness issue, never replaced with a fabricated value.
- In the same form, add a clear `Project` / `Project + concern` applicability choice: the former saves `{ skillId, projectId }` and **does not require/display** a Concern field; the latter saves `{ skillId, projectId, concernId }` using only that Project's validated manifest concerns. Reset an obsolete concern only on a relevant Project/mode change. Keep exact stable row identity and unchanged inactive references.
- For a READY Project without concerns, present: **"This project's manifest defines no concerns; project-scoped skills remain available."** Show project-only editing as valid, and concern-specific editing as unavailable without suggesting a phantom concern taxonomy.
- Reuse the existing Settings configuration query and the S2 pure selection owner. Project-only view identifies definitely effective required/project matches and separately lists eligible concern references; only an exact selected WorkItem/task concern set supports an effective concern-scoped claim. Retained inactive Order references are never shown as applied. No duplicate rule derived from UI labels.
- Integrate S4's exact Project applicability preview and optional WorkItem-exact effective view into the same guarded Save/Cancel flow. Do not create a fictitious shipped-default upgrade while S3 preserves shipped bytes; no new Settings destination, HTTP shape, registry, selector decision owner or second editor.

**Exit:** Browser + actual daemon tests demonstrate one no-concern Project adds and persists a project-only skill, a valid concern is required only for concern-scoped skills, and the upgrade review preserves all unrelated settings.

### S6. Productive and integration verification

**Owners:** `tests/agent-instructions.test.ts`, `tests/daemon-settings.test.ts`/existing scenario owner, `tests/workbench-browser.test.ts`, and actual installed-provider certification where affected.

- Start a newly admitted ordinary STAGE Run on a READY non-Order Project with no concerns; inspect retained instruction binding and provider-facing method text. Prove exact expected required/project-only skills and absence of unrelated Order-specific skills.
- Add a real Project concern and WorkItem classification; prove concern-scoped skill applies only to the matching classified WorkItem and never to an unclassified one. Prove exact project and source isolation for two concurrently configured repositories.
- Test retained v1/v2 configurations before any save, the new pair-containing write under the updated runtime, no silent fallback for an older runtime/rollback, preview/explicit adoption, expected-SHA conflict, restart persistence, unchanged pre-admission Run bindings, no auto migration and missing/removed/disconnected Project/concern views. Unknown WorkItem concerns must not display conditional skills as effective.
- Exercise actual daemon/HTTP Settings command handling; mocked browser-only selectors are supplementary evidence, not an end-to-end substitute.

**Exit:** No effective methodology is inadvertently absent because the Project is not `order` or has no concerns; optional specializations remain correctly selective.

## 4. W — One-toolbar, actionable-rail, document-first design

### W0. Non-negotiable composition

~~~text
ROW 1     Order > real Project > WorkItem title [Edit] | Context Archive | OpenCode Settings Theme
ROW 2     Ten canonical stage cells; each eligible direct action has its own visible verb and accessible name, plus an independent inspect target
PRIMARY   Document body, or independent Dialogue transcript scrollport | compact Activity chronology
FOOTER    One eligible decision/status/Cancel row + one input/Send row (Dialogue only)
~~~

No additional identity, ready/banner, duplicated source heading, detached Start, permanent Git-state slab or empty attention region. Historical inspection is nonmutating. A stage command is an actual operator mutation, never an undisclosed side effect of an unlabeled stage-selection control; ordinary inspection must never dispatch a command.

**When there is no admitted outcome, do not show three large disabled decision buttons.** Show one concise pending state and only eligible direct actions, with Cancel in that **same** row. Keep exact human decision, required-input question, proposal consent, error and recovery visibly available when current. The composer retains its draft and processing continuity but not a repeated Conversation heading and several paragraphs restating current status.

The footer must remain a **real measured in-flow row** below the transcript scrollport. The final substantive message/evidence action remains fully visible at scroll end after resizing, polling, or browser zoom. No absolute-overlay or CSS-only concealment.

Activity uses one desktop header row containing Activity, Attempt, view and order selectors with explicit accessible names, not two stacked labeled full-width dropdowns. Retain all RunEvents, chronological order, live-edge anchoring and related-resource actions. Related material uses a compact bounded list; typography stays legible by reducing oversized padding, not substantive content.

### W1. Restore existing P3/P4/P6 authority in place

**Workbench P3:** Rewrite affected `docs/requirements/workbench.md` §§3.8, 5.2–5.6, 11–14, 17–18 for one toolbar/actionable rail, compact **nonoverlapping** Dialogue footer with one decision/Cancel row and input/Send row, a one-row Activity/Attempt/filter/order header, chronology-first supporting pane, transient success and persistent error. Preserve human questions/consent, transcript, history and source/Git actions.

**Architecture and contracts:** In `docs/architecture/workbench.md` §§4.11, 8.1–8.5 and `docs/architecture/workbench-theme.md` §§8.2/10, assign existing Astryx ChatLayout/footer, WorkbenchTimeline and related-material scroll ownership and correct the nine-column illustration (ten actual stages). `docs/contracts/canonical-contracts.md` updates only the new instruction-selector/effective-method contract, without reopening the already-corrected R1 historical/prospective lifecycle clauses. Keep one source owner for each rule and preserve all existing accepted human decisions.

**Exit:** Current S/W owners agree on exact skill selection and installed-state continuity, compact upper/lower Workbench geometry, and canonical action-admission composition; the already-corrected human-led R1 authority remains unchanged. Replace superseded owning passages, never append competing standards.

### W2. Refine the existing shared toolbar; do not recreate the Workbench shell

**Exact current component graph:** `ui/src/app.tsx` renders `WorkbenchToolbar` into `WorkbenchAppShell`'s `AppShell.topNav`; nested `WorkItemWorkspace.tsx` owns title edit, source-SHA guard, Context, Archive, confirmations and its `WorkItemIdentityRow`. `WorkbenchWorkItemShell` owns the existing `Layout`, rail, primary material and Context panel/Drawer. **All remain reusable.**

- Add one stable **WorkItem-scoped content slot** within `WorkbenchToolbar`, populated by the already-mounted `WorkItemWorkspace` identity/action subtree (a React portal into the existing toolbar is acceptable). The workspace continues to own title/Archive mutation state and callbacks. Do not copy command ownership to `App`, add toolbar state mirrors, or remount the editor on routine observation refresh. Queue and Settings retain the same global toolbar without a WorkItem slot.
- Remove **only** `WorkbenchWorkItemShell`'s duplicated identity region; keep the existing `Layout`/Context Drawer, responsive ownership and rail. Reuse the local `WorkItemIdentityRow` editor/action composition as the top toolbar slot instead of wholesale replacing it. `WorkbenchAppShell` and the pinned Astryx shell remain intact.
- Order the unified header as product/queue → configured Project/switch → one truncated WorkItem title with same-line Edit/Save/Cancel → Context/Archive → OpenCode → Settings → theme. Preserve one expected-hash title save, exact disabled/confirmation semantics, accessible focus and one-line stable desktop geometry; collapse lower-priority utilities only at constrained widths.

**Exit:** A single existing toolbar carries the interactive WorkItem identity exactly once; the three-row shell duplication is gone without a new state owner, new navigation system or changed source/Archive commands.

### W3. Refine the existing ten-step rail into the action owner

**Existing graph and integration owner:** `WorkItemWorkspace.tsx` derives rail reach/attention from `deriveWorkflowRail` and currently presents Start/Retry/Resume/Reconcile and `currentOwnerAction`. December 9 R2-A/R2-B own extraction of the single canonical command-admission decision into the existing pure core and its render/dispatch integration; this December 10 rail must consume that corrected decision and not preserve the old `canStart`/`canRetry`/`canResume`/`canReconcile` branches as independent authority. `WorkflowRail.tsx` and domain-blind `WorkbenchRail.tsx` remain reusable.

- Consume December 9 R2-A's admitted canonical command and R2-B's existing command-dispatch mechanism for the relevant current WorkItem/Run; do not recreate eligibility in `WorkItemWorkspace`, `WorkflowRail` or `WorkbenchRail`. Project the *one* admitted command onto its owning stage cell, keeping all ten reach/status cells. The domain-blind rail receives a visible action label, disabled/pending state, one command callback and a separate observational selection callback; daemon admission rechecks fresh facts.
- **IDEA example:** Work request remains CURRENT; Research is UNREACHED until an admitted daemon Start. The Research cell contains a distinct, visibly labeled and accessibly named **Start Research** command target, not an unlabeled stage-selection side effect or detached Start banner. Inspecting Research or Work request remains observational.
- For an already current stage, display only its exact admitted direct Retry/Resume/Reconcile command as a visible verb within the cell; keep processing, blocker, stale and action-required summaries compact. Evidence-dependent acceptance, human-input, sign-off, QA and consent controls remain in their owning material; rail inspection navigates to them and never decides on their behalf.
- An actionable cell has separate sibling command and inspect targets (never nested buttons), with distinct accessible names, focus order and keyboard activation. Clicking/pressing Enter/Space on **Start Research** dispatches exactly one admitted Start; clicking/activating **Inspect Research** only selects material. Currentness, dirty and pending restrictions derive from the existing shared canonical decision plus local presentation gates. No historical mutation, duplicate dispatch or command hidden behind a stage name.

**Exit:** Visible **Start Research** works by mouse and keyboard through the single admitted command; **Inspect Research** and historical rail navigation never mutate. Real daemon refusal/currentness and accessible action-identity browser tests pass.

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

The **coordinator** owns branch custody, canonical decisions, sequencing, dispatch, diff audit, integration, final CI and separately authorized installed acceptance. Pin `release/v0.6.0`, read `AGENTS.md` and resolve §1 P1–P6 once for the new S/W contract; the December 9 exception does not waive new authority edits. D-01 edits only outstanding S/W canonical owner clauses. Before W-02, reconcile the December 9 R2-A pure command-selection interface and R2-B browser dispatch/observation handoff on the same pinned branch: use their completed interface or integrate that exact dependency first, without duplicating its work or requiring the entire December 9 testing tranche to finish. No parallel write to overlapping files across plans. Sub-agents receive named files/edits only; no investigation, architecture rediscovery or live-installation access.

**Prompt format sent separately for every task (do not give agents the whole plan):**

> Implement **[TASK ID]** on pinned Order `release/v0.6.0` commit **[SHA]**. Read only **[listed source files]** and this exact task/authority excerpt. Write only **[write allowlist]**. Make **[listed edits]**, retain **[listed invariants]**, and run **[listed tests]**. Return changed paths/diff, command results and the exact remaining failing criterion (or NONE). Do **not** investigate, redesign, infer applicability, add DTOs/state owners/dependencies, change unrelated files, delegate, commit, push or inspect the live installation.

**Single-writer rule:** sub-agents return detached patches; only the coordinator integrates audited blobs/trees on the single existing branch, non-force expected-head update. No two agents, including December 9 and December 10 agents, write `WorkItemWorkspace.tsx`, `WorkflowRail.tsx`, `WorkbenchRail.tsx`, shared core admission or overlapping UI tests concurrently. December 9 owns canonical Start/Retry/Resume/Reconcile selection and HTTP mutation factories; December 10 owns the rail presentation after that interface is available. Batch checkpoints, rerun invalidated proof, require full exact-head CI and keep separate installed verification; no parallel policy implementations or transient verifier in the final tree.

### 5.2 Closed task packets

**D-01 — Canonical S/W owner corrections (no lifecycle rework).**
**Write only:** `docs/requirements/project-governance-integration.md`, `docs/architecture/technical-architecture.md`, `docs/contracts/canonical-contracts.md`, `docs/architecture/opencode-integration.md`, `docs/requirements/installation-readiness.md`, `docs/requirements/workbench.md`, `docs/architecture/workbench.md`, `docs/architecture/workbench-theme.md`.
**Edits:** Rewrite only affected S/W owning clauses: strict project/concern skill selector and shared effective/applicable selection; preserved old saved configuration and explicit adoption/update recovery; ten-stage actionable rail with distinct command/inspect targets; one app toolbar, compact in-flow two-row Dialogue footer, one-line Activity selection and compact related materials. Remove superseded three-row/inspection-only/oversized-footer/nine-column design rules in place. `work-lifecycle.md`, `lifecycle-context.md` and `work-item-documents.md` already encode the repaired human-led R1 rule and are read-only; avoid changing R1 text in `canonical-contracts.md`. Preserve unrelated and historical authority.
**Gate:** coordinator audits all **eight** changed canonical documents together, exact blob bytes, references, historical protections and full candidate diff; commit the coherent authority delta before S/W production edits.

**S-01 — Pure strict selector and retained method.**
**Write only:** `src/core/contracts.ts`, `src/core/agent-instructions.ts`, `tests/agent-instructions.test.ts`.
**Edits:** Strict `InstructionConditionalSchema` concern triple/project pair and mode-aware `refineInstructionConfig` keys; preserve old v1/v2 config reads, single current saved-file owner and unchanged historical binding bytes. Widen `InstructionMethodSchema.skills[].matches` to retain old triples and admit new project-only pairs. Factor exact pure skill applicability in `src/core/agent-instructions.ts` and reuse it both in `resolveInstructionMethod` and S-03, without a second UI resolver or DTO: required first, exact project pairs, then matching concern triples, deterministic dedup and retained selection provenance. For unknown WorkItem concern sets expose only required/project definite matches and label concern references eligible, not effective. Preserve shipped JSON; test fixed 22/13/22/41/231 counts, 11/11 ID sets, mode identities, no-concern Project, exact and unknown concern contexts, isolation, retained v1/v2 configs and old Run hashes.
**Gate:** `node node_modules/vitest/vitest.mjs run tests/agent-instructions.test.ts --no-file-parallelism --maxWorkers=1`; `bun run tsc --noEmit`. **Dependency:** D-01.

**S-02 — Daemon selector admission, existing persistence.**
**Write only:** `src/daemon/settings.ts`, `tests/daemon-settings.test.ts`, `tests/daemon-settings-scenarios.ts`.
**Edits:** `validateInstructionSelectors` retains unchanged saved pair/triple identities, admits a new pair only for an exact configured READY Project and a new triple only for an exact Project manifest concern; rejects absent/unready/foreign references and preserves old inactive Order references. Keep `saveAgentInstructionsExpected`, shell writer, serialized existing Settings mutation and expected SHA. New pair-containing writes require the updated runtime; no old-runtime read promise or silent loss on downgrade. Tests: old v1/v2 readback, no-concern pair success, invalid Project/concern refusal, Project isolation, unchanged inactive triple, restart, stale PUT and explicit restore/no-downgrade boundary.
**Gate:** `node node_modules/vitest/vitest.mjs run tests/daemon-settings.test.ts --no-file-parallelism --maxWorkers=1`; `bun run tsc --noEmit`. **Dependency:** S-01.

**S-03 — Existing Workflows Settings and retroactive-selection UI.**
**Write only:** `ui/src/WorkflowsSettings.tsx`.
**Edits:** Reuse `readyProjects`, `concernsFor`, existing form/selectors and guarded `saveConfiguration`. Admit Project pair or Project+concern triple in existing add/edit/equality/validation/status/list keys. No phantom Concern selector. Use S-01's exact pure applicability for definite required/project skills; a concern binding is *eligible* for a Project but *effective* only for a selected WorkItem/task with resolved concerns. Keep inactive Order references visibly inactive. Review and apply explicit operator-selected assignment/skill/mode with typed before/after preview, Cancel and confirmation, existing expected-SHA Save/readback and all unrelated bytes/settings retained. No new endpoint, registry, separate editor or UI selection algorithm.
**Gate:** `bun run tsc --noEmit`, with rendered tests owned by V-01. **Dependency:** S-02.

**W-01 — Existing toolbar/identity shell.**
**Write only:** `ui/src/app.tsx`, `ui/src/primitives/WorkbenchToolbar.tsx`, `ui/src/WorkItemIdentityRow.tsx`, `ui/src/primitives/WorkbenchWorkItemShell.tsx`.
**Edits:** Keep `WorkbenchAppShell.topNav`, existing `WorkbenchToolbar` global controls and WorkItem identity editor/action subtree, `WorkbenchWorkItemShell.Layout`/Context Drawer. Add a stable route-scoped **portal target inside the existing destination breadcrumb position**, replacing rather than duplicating plain WorkItem title when populated. Retain title/Context/Archive exact controls owned by mounted `WorkItemWorkspace`; remove the now-redundant `identity` slot only from `WorkbenchWorkItemShell`. Queue/Settings unchanged. Return the exact portal target identity for W-02. **Do not edit `WorkItemWorkspace.tsx`.**
**Gate:** integrated typecheck **after W-02** (temporary shell caller mismatch is expected before handoff). **Dependency:** D-01.

**W-02 — Actionable existing rail and WorkItem command owner.**
**Write only:** `ui/src/WorkItemWorkspace.tsx`, `ui/src/WorkflowRail.tsx`, `ui/src/primitives/WorkbenchRail.tsx`. December 9 R2-A/R2-B owns any prerequisite shared core admission and `useWorkItemCommands.ts` edits; the coordinator serializes overlapping WorkItem workspace work before W-02.
**Edits:** Portal existing title/Context/Archive identity subtree into W-01 target and omit the duplicate shell identity. Consume the **one** canonical Start/Retry/Resume/Reconcile admission result and existing mutation dispatch from December 9 R2-A/R2-B; do not preserve old browser-local `canStart`/`canRetry`/`canResume`/`canReconcile` branches as an independent decision source. Each eligible direct command has a visibly labeled and accessible action target inside its exact stage cell, a distinct sibling observational inspect target, and no nested buttons. Research remains UNREACHED until accepted Start; historical inspection never mutates. Suppress duplicate generic ready/currentOwnerAction banners while retaining genuine blockers, required input, consent, retry/recovery and exact error material. Keep mutation pending/dirty/currentness fences; no duplicate/fallback command.
**Gate:** `bun run tsc --noEmit`; V-01 browser plus real daemon action-refusal tests. **Dependency:** W-01 and the December 9 R2-A canonical admission/R2-B dispatch interface on the exact integrated branch.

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
**Write only:** `tests/workbench-browser.test.ts`, `tests/daemon-authority.test.ts`. Existing R1 correction suites (`tests/core/s9-daemon-decision.test.ts`, `tests/daemon-lifecycle.test.ts`) remain regression proof, not a second H implementation grant; S-01/S-02 own instruction tests. Reconcile December 9 overlapping browser-test work before editing.
**Edits:** Extend existing Chromium browser and daemon-admission tests without duplicate fixtures. Verify one top toolbar/ten-step actionable rail, exact visible and accessible **Start Research** versus observational **Inspect Research**, keyboard/mouse focus, one daemon Start, no historical mutation, Work request editor and Git consent, title/Context/Archive and no duplicated identity/ready slab. Dialogue: eligible decision/Cancel in one footer row, concise composer, exact question/error/draft/focus, full last transcript message without overlap through refresh/zoom. Activity: compact one-line title/Attempt/filter/order, selected event chronology/live edge and related links. Measure §W5 at all declared viewports/themes/zoom levels. Settings: distinguish definitely effective required/project methods, concern-eligible unknown contexts and exact WorkItem-effective concern selectors, with old saved state intact. Rerun **existing** Change/Defect negative-R1 provider-output and ACCEPT-refusal suites and historical Investigation/Audit/accepted-lineage cases on the final integrated SHA; do not reimplement H or treat old targeted green as final-candidate PASS.
**Gate:** `node node_modules/vitest/vitest.mjs run tests/daemon-lifecycle.test.ts tests/agent-instructions.test.ts tests/daemon-settings.test.ts tests/daemon-authority.test.ts tests/workbench-browser.test.ts --no-file-parallelism --maxWorkers=1`; coordinator runs exact normal `.github/workflows/ci.yml` including `bun ci`, format/lint/typecheck, Chromium, `bun tests/run-required-gate.ts`, Vite build, `bun scripts/package-release.ts`, SHA-256 and mandatory pinned productive OpenCode/Drive cases. Mocks do not certify true stage authority.
**Dependency:** D-01, S-01–S-03, W-01–W-06, W-04 styling and the overlapping December 9 R2-A/R2-B integration handoff all merged and typechecked. Final CI also reruns preserved R1 regression proof.

**I-01 — Current installed-environment acceptance, coordinator ONLY.**
**Git write allowlist:** none. Only after separate explicit operator authorization to update the actual running Order installation: observe exact READY Projects/manifest concerns and original saved SHA/bytes, then install/update through the approved installation path. Independently obtain the operator's exact project/assignment/skill preview consent before existing expected-SHA Settings save, restart/readback, and a new real provider Run proving retained methods and provider-visible text. Confirm old Run binding identity; never directly mutate live files, rewrite a Project manifest or infer consent from Git/CI. Missing installation access, update permission or Settings consent is **BLOCKED: installed remediation unverified**, not UAT ready.

### 5.3 Coordinator dispatch graph and checkpoints

| Wave | Parallel slots, disjoint write owners | Coordinator gate |
| --- | --- | --- |
| **A** | D-01 alone | Eight existing S/W canonical owners corrected in place; existing R1 authority and code untouched; audited coherent commit. |
| **B** | S-01 + W-01 + W-03 + W-05 in disjoint slots | Exact selector/toolbar/document/dialogue patches; no H production task and no overlapping December 9 source writer. |
| **C** | S-02 (after S-01) + W-02 (after W-01 and December 9 R2-A/R2-B action handoff) | Existing daemon selector admission and rail consumers integrate without duplicating canonical commands. |
| **D** | S-03 (after S-02) + W-06 (after W-02) in disjoint slots | Exact applicable/effective Skills Settings and compact Activity consumers; serialize any preceding browser-test or workspace change. |
| **E** | W-04 alone | One stylesheet owner consolidates full-screen geometry after React integration. |
| **F** | V-01 alone | Browser/Settings/skill proof plus unchanged R1 regression suites, complete integrated exact-head CI, productive/packager gates. |
| **G** | I-01 coordinator only | Separate installation-update approval then explicit Settings-change consent; actual installed proof or BLOCKED. |

**Agent output:** task ID, changed path(s), exact diff, test commands/observed outcomes and one precisely named failing acceptance (or NONE). Only coordinator owns branch Git changes and the combined human-authority/final UAT assessment; task agents do not investigate or redesign.

## 6. Mandatory UAT evidence and negative matrix

**S-UAT-01:** Admit a new ordinary WorkItem in a genuinely configured READY `pontivus-awb` without manifest concerns. Confirm Project selection is real, Concern has no invented values, and required baseline methods are actually bound in a new Run and provider-visible. Project-scoped specialists are not auto-selected without approved Settings binding; the Project-only preview may show them as available, not applied.

**S-UAT-02:** Explicitly bind a skill at `pontivus-awb` Project scope with no Concern, save exact expected hash, restart and prove a subsequent Run receives it while another Project does not. Bind a separate specialist to a real manifest concern and prove exact WorkItem/task concern admission; Project-only preview calls that reference eligible, not effective, until exact concern context is known.

**S-UAT-03:** Preserve existing saved v1/v2 configuration and shipped baseline; distinguish unchanged pre-change bytes from a new pair-containing save that only upgraded runtime can parse. Preview, cancel/consent, expected-SHA concurrency, restart, no-op, old immutable Run and explicit downgrade/recovery boundary. Only after separately authorized installation update and Settings preview consent perform I-01 on the actual user installation (old/new SHA and new provider-visible Run); otherwise report installed UAT BLOCKED.

**W-UAT-01:** At IDEA, assert two persistent rows and ten cells; **Start Research** is a visibly labeled, keyboard-accessible command within the Research cell, while its sibling **Inspect Research** only selects material. Work request stays CURRENT and Research UNREACHED until exact accepted daemon Start. One mouse/keyboard invocation admits at most one Start, pending/dirty/stale refusal protects it, and historical inspection cannot mutate.

**W-UAT-02:** Across R1/R2/DESIGN/PLAN/R3 blocked/processing/proposal/retry/reconcile states, action remains in exact stage cell when it is a safe direct command; evidence-dependent approval decisions remain owned by their content. Stale observations and pending mutation do not allow duplicates, foreign commands or premature advancement.

**W-UAT-03:** Title Edit/Save/Cancel and Context/Archive operate in the one header, retain expected hash/conflict/confirmation, and do not mount an identity row. All global links and theme controls remain reachable. Dirty-buffer route protection survives keyboard navigation and breakpoint/theme transitions.

**W-UAT-04:** In Work request, confirm no repeated "Work request", no "Canonical human-authored work definition", no duplicate WorkItem title, no generic ready banner, and no standalone Git-status row. Preserve **identical canonical source Markdown bytes** while removing duplicate presentation. Editing and explicit Git review/commit remain distinct and working; transient success feedback is nonblocking, while unresolved errors remain attached.

**W-UAT-05:** Use browser bounding boxes at 1914 × 946, 1366 × 768, 1024 × 768, 768 × 900 and 390 × 844; report exact toolbar, rail and first-content coordinates. Assert reference desktop budgets in W5. Test Light/Dark/System, zoom, keyboard/screenreader labels, overflow, focus restoration, and no unsupported duplicate navigation bars.

**H-UAT-01 (preserved regression):** Existing committed prospective R1 output/decision tests still reject new CHANGE/DEFECT `DISPROVEN`/`DUPLICATE`/`ALREADY_SATISFIED` provider outcomes and ACCEPT/settlement without changing source, Run history or WorkItem terminal state. Old outcomes/accepted lineage remain readable; Investigation/Audit retain human-gated completion. This is a final integrated regression gate, not a new H implementation task.

**H-UAT-02 (preserved invariant):** Provider output across R1/R2/DESIGN/PLAN/R3/Approval never independently authorizes human progression, return, sign-off or cessation; only exact current human intent plus admitted conformance/automatic post-acceptance successor entry changes state. Preserve recorded decisions and refusal no-write behavior, without opening a second lifecycle remediation.

**W-UAT-06:** Dialogue shows no big disabled decision strip before a proposal, Cancel shares one compact action row, composer/Send is one line, normal footer ≤110px and ≤50% before-state, and last full transcript message remains above footer at scroll end under polling, zoom and focus. Activity has a ≤52px one-line heading/Attempt/view/order, full accessible event chronology and compact Related material, under all §W5 viewports.

**V-UAT-06:** Run real integrated daemon HTTP/persistence/browser tests for Settings save, exact instruction selection, stage Start, Run binding, human-led Research admission, full Dialogue/Activity interactions and source/Git custody; rerun impacted installation/upgrade tests and existing required scenario inventory. Proof may reuse existing tests when they assert the actual new behavior, but do not weaken or rename old requirements just to produce green. Productive provider cases use the pinned runtime/Drive/Chromium boundary where required; simulated browser network responses alone are insufficient.

**V-UAT-07:** Before **UAT ready**, require current S/W canonical owner changes, completed S/W implementation, December 9 overlapping action interfaces integrated once, exact-head R1 regression preservation, and all affected tests/full CI on one commit including format/lint/typecheck/Chromium/productive/build/archive gates. No temporary workflow, waived test or unexplained critical installed-provider failure. **UAT ready** is not installed UAT PASS, a PR merge, version bump or public release.

## 7. Defect routing and prohibited shortcuts

- If the Project picker is empty because **no READY configured project exists**, show that exact readiness blocker; do not manufacture a project or bind to a different repository.
- If a Project is READY but has no concerns, Project-only method selection must still work. Do not require an optional concern to operate the entire Skills feature.
- If existing saved settings contain `order` conditionals inactive in the user's configured Projects, do not silently overwrite or retarget them. Show the exact saved-versus-effective difference and require explicit selected-binding preview/consent.
- If the workflow rail shows Start on an unreached stage, that is a **command affordance**, not forged reach history. Only an exact human-admitted command authorizes it; an agent's negative Research finding never supplies new terminal authority.
- If a critical failure needs sustained human attention, show it in the actual owning material; "toast-only" does not satisfy error/consent/custody visibility. Footer density must not conceal a human decision or clip the last transcript message.
- If moving toolbar ownership would create a second title mutation owner or copied workflow state, recompose the existing shared shell/components instead. Do not add an independent header state mirror.
- If a provider/CI/installed proof fails, fix the identified source owner and rerun invalidated evidence, not the test oracle without proving its obsolescence.
- The December 9 R2-A/R2-B shared admission/dispatch handoff is a prerequisite for W-02 and must be integrated without competing UI business policy; its remaining testing/certification obligations are separately completed before final UAT disposition. Any temporary Actions scaffolding must be absent from the final tree, and no inherited success may be claimed.

**Definition of done:** A READY Project without concerns receives only its actual required baseline until explicit project-scoped selections are saved, with accurate eligible/effective preview and no silent re-scoping of Order's 231 conditionals. One shared toolbar, an accessibly actionable ten-cell rail with independent inspection, and a compact readable document/dialogue/activity layout operate through one canonical decision owner. Old settings/Run/lifecycle history remain valid, R1 negative-outcome regression stays green, the December 9 overlapping interface is integrated, full exact-head CI passes and separately authorized installed acceptance is proved (otherwise explicitly BLOCKED).
