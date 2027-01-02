# Markdown workbench extension

**Status:** Binding functional design  
**Canonical concern ID:** `GW-DOC-MARKDOWN-WORKBENCH`  
**Versioned concern ID:** `GW-DOC-MARKDOWN-WORKBENCH-V2`  
**Pyramid layer:** P3 functional requirements

## 1. Purpose

`GW-FR-005-LOCAL-WORKBENCH` in `GW-DOC-WORK-LIFECYCLE` already owns Order's general local-browser workbench requirement. This document does not replace or restate that concern.

This document owns the operator editing and presentation of human Markdown narrative inside one typed installation-local SOURCE/R1/R2/DESIGN/PLAN/R3 revision: selected Project/catalog and role navigation; exact Markdown fields, Edit/Preview/Split and guarded local dirty conflict; settled action refusal across refresh; human clarification, Readiness/Approval and read-only terminal evidence.

It does not own identity, schema, phase admission, provider runs, Approval, QA, SQLite, HTTP or Git. Those remain at GW-DOC-WORK-ITEM-DOCUMENT-SYSTEM, GW-DOC-WORK-LIFECYCLE, GW-DOC-LIFECYCLE-CONTEXT, GW-DOC-TECHNICAL-ARCHITECTURE and GW-DOC-CANONICAL-CONTRACTS. Its retained V1 edition governs the installed legacy repository Markdown editor only until exclusive cutover.

## 2. Operator model

The workbench presents one coherent WorkItem workspace over canonical Order state.

The operator works with two classes of material:

1. **governed typed lifecycle revisions**, whose exact human Markdown fields may be authored when the owning lifecycle permits;
2. **implementation/runtime outputs** that are inspectable but are never directly editable through Order.

The primary interaction principle is:

```text
before sign-off: govern one selected typed revision through Markdown fields + lifecycle actions
after sign-off: inspect execution/validation/candidate state; do not edit production outputs
```

Order is therefore a governed Markdown workbench, not an IDE.

## 3. Queue and SOURCE operations

The queue presents the existing installation-local WorkItems and their selected immutable SOURCE, stage, current attention, kind, Project and archive state. Query/refresh consumes daemon canonical observations; the browser never scans project WorkItem directories, infers new WorkItems from files or builds its own queue/state rule. A clone alone has no WorkItems. SOURCE conflicts and missing material expose exact role/revision and owning refusal, not a request to refresh repository sources.

## 4. Governed WorkItem creation

Choose one configured Project, governed kind/schema, optional concerns and a human title/request. The daemon creates one WorkItem, immutable SOURCE revision and selected SOURCE head under the canonical guarded transaction. UI creation and later direct SOURCE editing share that owner; neither chooses a repository documentation root or writes Git. The operator need not type process identifiers or paths.

## 5. Lifecycle revision workspace

The same lifecycle navigation presents SOURCE/R1/R2/DESIGN/PLAN/R3 in order when the kind permits. Each role distinguishes current selected revision, proposed draft, historical/signed inspection, material freshness and permitted edits. The primary editor displays **the exact human Markdown fields inside the canonical JSON** alongside controlled structured fields. No rendered heading, document path, format string or browser selection is policy authority. Raw revision/hash details remain available through secondary inspection. No arbitrary repository explorer is introduced.

## 6. Governed SOURCE and lifecycle editing

Normal authoring permits eligible controlled SOURCE and R1/R2/DESIGN/PLAN fields, with the exact Markdown narrative preserved as authored. The current stage, active Run, selected revision and Save custody govern editability. R3 remains independent and read-only in the editor; a lawful `GW-DOC-CANONICAL-CONTRACTS` §11.2 whole-set repair uses the existing Review consent boundary, not direct R3 editing. Project P2–P6 files retain their separate governance proposal/adoption and Git authority; the Workbench is not a general project-file editor.

A Save is a guarded, optimistic expected-revision mutation. It creates/selects one new immutable revision without implicit human acceptance, Git document stage/commit, source normalization or loss of dirty buffer on conflict. Currentness and Return behavior follow existing lifecycle and stage-admission owners. Edit/Preview/Split work over the same local Markdown field buffer and maintain exact authored text.

## 7. Markdown editor behavior

The editor must be clear and suitable for ordinary Markdown authoring.

It provides at minimum:

- the exact current Markdown text;
- a visible dirty/unsaved state;
- explicit Save and Cancel/Revert-to-loaded-content actions;
- save-conflict feedback when the loaded snapshot is no longer current;
- validation feedback when the edited WorkItem source no longer satisfies its canonical source/schema contract;
- read-only presentation for documents that are not editable under §6.

The editor must not transform the operator's Markdown into an alternate rich-text authority. For successor lifecycle revisions, the operator edits the exact declared human Markdown **field** in the selected typed SOURCE/R1/R2/DESIGN/PLAN content; controlled metadata and revision identity are shown separately without exposing a repository front-matter/H1 file as writable authority. `GW-FR-087-WORKITEM-AUTHORING-OWNERSHIP` and `GW-FR-088-WORKITEM-METADATA-PRESERVATION` keep metadata system-controlled, preserve unchanged fields on Save and permit read-only technical inspection of the exact full typed content.

Rendered Markdown preview and syntax-aware source editing are now part of the editor extension in §17. Code completion, repository-aware navigation and IDE-style editing remain outside the required behavior.

## 8. Interactive runs and durable intent

The existing interactive STAGE dialogue remains part of the WorkItem workspace.

The UI distinguishes transient conversation from durable Markdown authority.

When clarification materially changes originating intent under GW-DOC-WORK-ITEM-DOCUMENT-SYSTEM, present proposed exact wording in the selected SOURCE human Markdown field for operator review. Save uses the selected SOURCE `ArtifactRefId` as its expected base plus the exact Run/decision/custody fence under GW-DOC-CANONICAL-CONTRACTS §§18/35.8; it creates and selects one new immutable SQLite revision only on authorized acceptance. Refuse stale or competing saves without changing the phase or losing the local draft. No automatic chat write, second editor or project-authority adoption; permanent authority changes require separate consent.

The workbench must not silently copy a chat answer into Markdown or silently treat the answer as durable authority.

Non-authoritative conversation/evidence that does not change durable intent remains ordinary Run/RunEvent history and need not cause a Markdown write.

## 9. Freshness, blockers and recovery

Show the last settled current action-specific refusal, affected SOURCE/role/revision and exact recovery owner throughout pending or failed polling. Only a newer coherent admitted observation may supersede it. A stale selection or local draft cannot enable an unavailable action, and an observed refusal does not reset the human-selected phase. The UI does not calculate eligibility, infer a Return or introduce a second workflow-status store.

## 10. Lifecycle package navigation

The operator can navigate the exact selected or historical SOURCE, R1, R2, DESIGN, PLAN and R3 revisions without interpreting a filename or reconstructing material from a document list. Each role exposes current/proposed/signed status, exact Markdown and other controlled fields, read-only provenance and lawful editing. Canonical revisions are retrieved by WorkItem/role/revision; path and Git state are relevant only to separately governed project authority. Run/Event history stays at its existing owner.

## 11. R3 and sign-off package review

The Workbench presents the precise immutable selected SOURCE, PLAN, R3 and material dependency graph and the independently verified external Git baseline, with signed task scope and proof. A saved draft is not an adopted or signed revision. The operator can inspect these exact values from Approval without making them mutable. Stale selected identity or pending publication blocks sign-off; a Git commit of lifecycle documentation is not required for the successor SQLite edition. Existing pre-cutover Git-native sign-off still requires its recorded committed PLAN and source under the retained V1 edition.

## 12. Execution, validation and candidate inspection

The execution/candidate inspection capability itself remains owned by `GW-FR-005-LOCAL-WORKBENCH`, `GW-DOC-EXECUTION-CONTROL-PLANE-V1` and `GW-DOC-VALIDATION-STANDARD-V1`.

This extension owns only the editor boundary: once a WorkItem is in EXECUTION, AWAITING_ACCEPTANCE or COMPLETE, the existing task/Run/validation/evidence/candidate surfaces remain inspection-only. Order exposes no Markdown-editor mutation action for candidate code, tests, configuration, patch/evidence bytes, RunEvents, Approval records, ExecutionTask state or SQLite/runtime state.

Signed lifecycle Markdown may remain inspectable, but changing it requires returning through the governed upstream lifecycle rather than editing signed bytes inside the execution view.

## 13. Investigation and audit completion

`INVESTIGATION` and `AUDIT` WorkItems may terminate without implementation under `GW-DOC-WORK-ITEM-DOCUMENT-SYSTEM`.

The terminal workbench view must present the evidence-backed result as successful non-delivery completion rather than as a failed or incomplete execution flow.

For an investigation, the operator can inspect the terminal finding/evidence.

For an audit, the operator can inspect the terminal verdict/findings/evidence.

The terminal view provides an explicit **Create linked remediation** action that lets the operator choose `CHANGE` or `DEFECT`. That action creates a distinct source-backed WorkItem in the same project through the normal authoring catalog and preserves the immutable same-Project remediation linkage required by the canonical SOURCE contract. Cross-project follow-up is created separately rather than overloading this remediation lineage. The action must not silently convert the completed investigation/audit into implementation work.

## 14. Lifecycle persistence and independent Git

The successor's guarded lifecycle Save selects an immutable installation-local revision; it does not stage or commit WorkItem documents. Display editor-unsaved, saved-selected, proposed, stale and signed states distinctly. The prior WorkItem documentation Git-status/save/eligibility controls belong only to the installed Git-native predecessor until exclusive cutover and do not ship with the successor. Project governance/adoption, repository identity repair, candidate Git effects and release Git retain their independent owners. The editor has no repository commit permission.

## 15. Functional requirements

### GW-FR-020-WORKBENCH-SOURCE-OPERATIONS
<!-- order-requirement:GW-FR-020-WORKBENCH-SOURCE-OPERATIONS -->

**Required behavior:** Queue, current SOURCE selection and current blockers derive from installation-local canonical observations.

**Acceptance criterion:** Refresh/restart shows the same WorkItems and exact selected SOURCE; a clone fabricates none.

**Failure/negative behavior:** Browser file discovery or secondary source validation is prohibited.

### GW-FR-021-MARKDOWN-WORKSPACE
<!-- order-requirement:GW-FR-021-MARKDOWN-WORKSPACE -->

**Required behavior:** The Workbench navigates current/proposed/historical SOURCE/R1/R2/DESIGN/PLAN/R3 typed revisions in lifecycle order.

**Acceptance criterion:** The operator can inspect exact human Markdown and structured fields without interpreting paths.

**Failure/negative behavior:** No arbitrary file browser or inferred approval.

### GW-FR-022-GOVERNED-MARKDOWN-EDITING
<!-- order-requirement:GW-FR-022-GOVERNED-MARKDOWN-EDITING -->

**Required behavior:** Eligible controlled fields and Markdown narrative save through one revision-bound guarded command.

**Acceptance criterion:** A stale save fails and retains the unsaved local buffer; accepted phase does not change.

**Failure/negative behavior:** No direct JSON database edit, implicit Git commit or R3 authority bypass.

### GW-FR-023-MARKDOWN-SOURCE-FIDELITY
<!-- order-requirement:GW-FR-023-MARKDOWN-SOURCE-FIDELITY -->

**Required behavior:** the editor exposes and saves the exact Markdown source rather than an alternate rich-text representation.

**Acceptance criterion:** the operator can see the exact text being persisted and cancel/revert unsaved browser-local edits.

**Failure/negative behavior:** the UI must not introduce a parallel rich-text/AST source of truth or silently rewrite Markdown merely for presentation.

### GW-FR-024-LIFECYCLE-FRESHNESS-VISIBILITY
<!-- order-requirement:GW-FR-024-LIFECYCLE-FRESHNESS-VISIBILITY -->

**Required behavior:** the workbench exposes canonical stale/blocked/current state and the owning recovery stage/action for source and lifecycle documents.

**Acceptance criterion:** when an edit or external change invalidates downstream work, the operator can see what became stale and which governed action is required next.

**Failure/negative behavior:** the UI must not independently infer return stages or present a generic resume action when the canonical state identifies a more specific blocker.

### GW-FR-025-DURABLE-INTENT-INTERACTION
<!-- order-requirement:GW-FR-025-DURABLE-INTENT-INTERACTION -->

**Required behavior:** human clarification that materially changes durable originating intent remains separate from transient Run conversation and requires an explicit guarded update to the selected typed SOURCE Markdown field (or separately adopted permanent project authority) before downstream stages may rely on it.

**Acceptance criterion:** the operator confirms exact SOURCE wording against the expected selected revision and applicable Run/decision fence; successful Save selects a new immutable SOURCE, updates dependent currentness and survives restart/provider loss. Cancel or conflict keeps the old head and local draft and cannot grant a human decision.

**Failure/negative behavior:** the Workbench cannot promote chat into SOURCE, rewrite repository WorkItem Markdown, bypass revision CAS or infer phase/authority acceptance.

### GW-FR-026-SOURCE-BOUND-SIGNOFF-INTEGRATION
<!-- order-requirement:GW-FR-026-SOURCE-BOUND-SIGNOFF-INTEGRATION -->

**Required behavior:** the existing sign-off review displays the exact selected immutable SOURCE/PLAN/R3 revisions, frozen dependency closure, currentness, signed task scope and separately verified external project/Order Git baseline.

**Acceptance criterion:** the operator can inspect the exact typed revision and its human Markdown fields from the existing sign-off surface; a new SOURCE/upstream revision, changed material graph or external committed baseline refuses stale sign-off without rewriting the earlier approved historical package.

**Failure/negative behavior:** no second package-hash/task/Approval representation, file-based lifecycle signature, implicit accepted draft or retained Approval authority after changed material.

### GW-FR-027-READONLY-EXECUTION-EDITOR-BOUNDARY
<!-- order-requirement:GW-FR-027-READONLY-EXECUTION-EDITOR-BOUNDARY -->

**Required behavior:** the Markdown workbench does not add editable production-output controls to the execution/candidate inspection surface already owned by the existing workbench/execution/validation concerns.

**Acceptance criterion:** signed/lifecycle Markdown and execution evidence remain inspectable under their existing owners while no editor mutation is offered for candidate code/tests/configuration, patch/evidence bytes, validation events, approvals, task state or runtime persistence.

**Failure/negative behavior:** the Markdown editor must not become a production-code or runtime-state editor after sign-off.

### GW-FR-028-NONDELIVERY-TERMINAL-VIEW
<!-- order-requirement:GW-FR-028-NONDELIVERY-TERMINAL-VIEW -->

**Required behavior:** completed investigations and audits are represented as evidence-backed terminal results even when they create no implementation work.

**Acceptance criterion:** the operator can inspect the final finding/verdict/evidence and, where remediation is desired, create a separately governed linked CHANGE/DEFECT.

**Failure/negative behavior:** the workbench must not force investigation/audit results into DESIGN/PLAN/EXECUTION merely to obtain a successful terminal UI state.

### GW-FR-029-NO-IDE-SCOPE
<!-- order-requirement:GW-FR-029-NO-IDE-SCOPE -->

**Required behavior:** Order's editable surface is bounded to governed Markdown authoring described by this document.

**Acceptance criterion:** ordinary repository implementation files remain inspectable only where existing evidence/candidate surfaces require it and are never exposed as editable workbench documents.

**Failure/negative behavior:** no generic file explorer/editor, IDE workspace, production-code mutation path or repository-wide save operation is introduced.

### GW-FR-062-EXPLICIT-DOCUMENTATION-GIT-SAVE
<!-- order-requirement:GW-FR-062-EXPLICIT-DOCUMENTATION-GIT-SAVE -->

**Required behavior:** Successor WorkItem lifecycle Save selects an immutable SQLite revision and never performs a documentation Git commit.

**Acceptance criterion:** A normal SOURCE/R1/R2/DESIGN/PLAN save leaves project Git untouched; project authority Git retains its independent writer.

**Failure/negative behavior:** No duplicate WorkItem Git save/stage/commit command or background publication.

### GW-FR-063-DOCUMENTATION-GIT-STATUS
<!-- order-requirement:GW-FR-063-DOCUMENTATION-GIT-STATUS -->

**Required behavior:** Show unsaved local edits, selected persisted revision, proposed and signed state separately.

**Acceptance criterion:** A saved draft is never presented as Git-committed, accepted or backed up.

**Failure/negative behavior:** Do not infer workflow maturity from repository Git status.

### GW-FR-071-DOCUMENTATION-GIT-ELIGIBILITY
<!-- order-requirement:GW-FR-071-DOCUMENTATION-GIT-ELIGIBILITY -->

**Required behavior:** Guarded lifecycle Save/action eligibility is derived by the canonical core from selected revision, Run, role and authority.

**Acceptance criterion:** Stale, active-Run, foreign or conflicting actions refuse before effects and retain drafts.

**Failure/negative behavior:** No browser-policy copy or WorkItem documentation Git eligibility path.

### GW-FR-072-REPOSITORY-LOCAL-GIT-IDENTITY
<!-- order-requirement:GW-FR-072-REPOSITORY-LOCAL-GIT-IDENTITY -->

**Required behavior:** Project/repository Git identity repair and authorized non-lifecycle Git effects remain at their independent Git owner.

**Acceptance criterion:** Existing account/configuration, project authority and candidate Git do not regress when WorkItem document commits retire.

**Failure/negative behavior:** No invented Git actor or unrelated repository mutation is introduced.

## 16. Explicit non-goals

This workbench extension does not authorize:

- a generic repository browser/editor;
- code/test/configuration editing;
- arbitrary project-authority editing;
- rich-text as a second document authority;
- semantic-diff classification of whether edits are important;
- automatic chat-to-Markdown rewriting;
- changing lifecycle stage semantics or R3 independence;
- replacing project artifacts with Order-owned duplicate documents;
- automatic/background commit, push, PR, merge or deployment controls; the successor Workbench has no lifecycle documentation Git commit.
- WebSocket/SSE/provider token streaming;
- a second browser state store;
- user-defined WorkItem kinds or lifecycle stages.

## 17. Downstream design obligations

Existing P4/P6 owners supply one typed SOURCE/role schema, immutable selected revisions, expected-base Save and admitted current/proposed/signed state. Workbench reuses Project/catalog, stage-admission/HTTP, CodeMirror and local dirty/feedback/terminal presentation; no second editor policy, repository WorkItem file parser, document Git command, provider workflow, execution authority or test harness. Project governance and candidate Git remain independent.

## 17. Functional addendum — exact-source Markdown editor extension (2026-11-13)

The governed Markdown workspace remains source-authoritative. This addendum improves the authoring and reading experience without changing what is canonical, editable, signable or persisted.

### 17.1 Operator outcome

A governed Markdown document must feel like a proper document-authoring surface rather than a plain multiline form field.

For every editable WorkItem/R1/R2/DESIGN/PLAN document:

- the operator edits the exact human-authored Markdown field of the selected typed role;
- Markdown structure is visually distinguishable while editing;
- ordinary Markdown authoring actions such as list continuation, undo/redo, search and selection behave as expected;
- the rendered document can be inspected without leaving the selected lifecycle document;
- Save, Cancel, conflict handling and dirty-state admission retain their existing interaction semantics, binding the exact expected immutable revision identity.

Signed material and historical assessments remain read-only under the existing lifecycle rules.

### 17.2 Canonical Markdown-field invariant

The one P6 typed SOURCE/role revision—not a repository Markdown file—is the persisted authority. The editor buffer is exact operator-authored Markdown inside its declared field. The system-controlled SOURCE metadata and other machine facts remain canonical typed content, not a duplicate browser reconstruction. Save submits only admitted edits against the expected immutable revision/upstream identity and persists a new revision after daemon admission. Exact complete revision content stays technically inspectable, never a second editable file. Cursor, undo, syntax tree and viewport are UI-local and cannot be persisted or hashed as content, normalize untouched Markdown or change identity. Mode changes never change the selected revision or buffer.

### 17.3 Document presentation modes

The selected document supports these presentation modes:

1. **Edit** — full primary-canvas exact-source Markdown editor.
2. **Preview** — rendered Markdown using Order's existing safe read-only Markdown presentation.
3. **Split** — source editor and rendered preview side by side when the available width can support both without making either unusable.

On constrained widths, Split may be unavailable or collapse to Edit/Preview switching. Responsive behavior must preserve the current document, dirty buffer, cursor/selection where practical, and Save/Cancel/conflict state.

Read-only documents open in Preview by default and may expose exact-source inspection where useful, but no editing action is added.

### 17.4 Source-editing ergonomics, toolbar and authoring composition

The editor must provide the following ordinary Markdown-authoring behavior:

- Markdown syntax highlighting;
- soft line wrapping suitable for prose;
- undo/redo;
- search and replace;
- keyboard selection/navigation expected of a source editor;
- Markdown-aware list/blockquote continuation and deletion behavior;
- fenced-code and inline-code syntax recognition;
- accessible focus and keyboard operation.

The editable source surface provides one compact **Markdown formatting toolbar**. The toolbar is a source-editing affordance, not a rich-text model. Its actions transform the exact current Markdown buffer and selection directly.

The required toolbar actions are:

- Undo;
- Redo;
- Heading level 1;
- Heading level 2;
- Heading level 3;
- Bold;
- Italic;
- Inline code;
- Blockquote;
- Bulleted list;
- Numbered list;
- Link;
- Fenced code block;
- Horizontal rule.

The toolbar may group structurally related commands. On a width that cannot support all commands, lower-frequency commands move into one discoverable overflow/menu treatment **before** the toolbar is allowed to become multiple independent stacked formatting rows. All commands remain keyboard accessible and discoverable.

The Markdown authoring composition is binding:

~~~text
document identity / current state
one editor-control region
task-relevant warning/error/conflict feedback when present
source / preview / split canvas
~~~

The editor-control region owns the Edit/Preview/Split mode, formatting commands and Save/Cancel state/actions in a deliberate compact composition. A control that operates on the document must remain visually and structurally adjacent to the document canvas it controls.

No generic Technical-details, Supporting-material/history, repository-inspection or other unrelated progressive-disclosure bar may be inserted between the editor-control region and the source/preview canvas. Supporting workflow-material selection remains outside the editor chrome in its semantic material owner. Exact SHA/commit/provider/schema/other technical identity belongs to the explicit WorkItem Context/technical-inspection surface rather than an inline editor disclosure.

Formatting behavior must be deterministic and reversible:

- inline actions wrap the current selection with the appropriate Markdown delimiters and select/place the caret predictably when the selection is empty;
- block actions add, replace or remove only the relevant Markdown line/block prefix/fence;
- repeated application should toggle/remove the formatting where that can be determined mechanically from the immediate source selection;
- formatting actions operate on the same source string used by Save;
- no formatting action may parse the whole document into another editable authority or normalize unrelated Markdown.

The toolbar must respect the same editability rules as the source editor and is absent/disabled for read-only documents.

Line numbers may be used when they improve source navigation but must remain visually secondary to the document itself.

These capabilities are source-editing aids only. They must not introduce repository autocomplete, language servers, code intelligence, multi-file editing or other IDE behavior.

### 17.5 Preview behavior

Render operator messages, reviewer questions and replies, historical conversation, findings and Markdown draft previews with the same safe prose presentation. Preserve heading hierarchy, paragraphs, nested lists, emphasis, quotations, tables, links and intentional inline and fenced code. Keep literal source, evidence and explicit diffs inspectable. Never infer code from sender or document role, strip fences or rewrite stored or submitted content.

Escape raw HTML, reject unsafe link schemes and suppress executable embeds for every sender. Wrap long prose and URLs within the reading width. Confine horizontal overflow to wide tables and code blocks. Use `GW-DOC-WORKBENCH-THEME` typography and spacing.

Preview renders the current in-memory Markdown buffer, not merely the last saved bytes, so the operator can inspect the document before saving.

Preview is presentation only:

- it cannot mutate the source;
- it cannot become a second document state;
- clicking or interacting with rendered Markdown must not rewrite source;
- arbitrary raw HTML does not gain an execution/rendering channel beyond the existing safe Markdown renderer.

The Preview surface should preserve readable prose width inside the full primary canvas. Split allocates sufficient width to both source and rendered document; it must not recreate a cramped inspector/editor layout.

### 17.6 Save, external refresh and conflict continuity

The existing optimistic Save/conflict contract binds exact immutable selected revision and current upstream identity, not a repository source-file SHA.

While an editable document has unsaved browser-local changes:

- server/query refresh must not overwrite the source buffer;
- a changed selected revision or upstream dependency is surfaced through the existing conflict state;
- switching Edit/Preview/Split does not clear dirty state;
- Cancel restores the exact loaded Markdown field from the selected revision;
- Reload current replaces the buffer only through the explicit existing conflict-recovery action.

A successful save updates the loaded source baseline and keeps the editor synchronized with the canonical refetched bytes without producing a false external-conflict state.

### 17.7 Cross-application reference finding

A prior Markdown-document editor implementation was inspected as an architectural reference. Its reusable lesson is ownership-oriented rather than technological:

- one cohesive hook owns editor mount/destroy and external-value synchronization;
- the feature surface owns feature-specific toolbar/actions;
- editor mechanics are separated from wire/domain persistence.

Order adopts that ownership pattern.

Order does not adopt another application's Markdown parse/serialize approach; exact human Markdown field bytes remain authoritative within the canonical typed revision, never an editor AST.

### 17.8 Explicit non-goals

This extension does not authorize:

- rich-text/WYSIWYG document authority;
- AST/ProseMirror/Lexical state as persisted document content;
- automatic formatting/normalization on load, mode switch or save;
- arbitrary repository-file editing;
- code completion, LSP, repository symbol navigation or IDE workspace behavior;
- collaborative editing;
- a second Markdown rendering stack;
- a new daemon, persistence, HTTP or lifecycle contract.

## 18. Markdown editor extension functional requirements

### GW-FR-065-EXACT-SOURCE-MARKDOWN-EDITOR
<!-- order-requirement:GW-FR-065-EXACT-SOURCE-MARKDOWN-EDITOR -->

**Required behavior:** existing syntax-aware editing operates on the exact human Markdown field of selected typed SOURCE/role revision, separately from controlled metadata under `GW-FR-087-WORKITEM-AUTHORING-OWNERSHIP`.

**Acceptance criterion:** Save persists the exact Markdown field in a new immutable typed revision after expected-base admission, preserving independent metadata.

**Failure/negative behavior:** the editor must not persist, sign or substitute an AST/rich-text/editor-state representation for Markdown, normalize untouched author content, or silently mutate WorkItem metadata while saving a body edit.

### GW-FR-066-DOCUMENT-EDIT-PREVIEW-MODES
<!-- order-requirement:GW-FR-066-DOCUMENT-EDIT-PREVIEW-MODES -->

**Required behavior:** governed Markdown supports Edit and Preview, plus Split where sufficient width exists, without changing the selected document or source buffer.

**Acceptance criterion:** mode changes preserve dirty/conflict/save state; Preview renders the current in-memory buffer; Split keeps both source and rendered document usable.

**Failure/negative behavior:** presentation-mode switching must not save, normalize, discard or replace Markdown.

### GW-FR-067-MARKDOWN-AUTHORING-ERGONOMICS
<!-- order-requirement:GW-FR-067-MARKDOWN-AUTHORING-ERGONOMICS -->

**Required behavior:** the source editor provides syntax highlighting, soft wrapping, undo/redo, search/replace, Markdown-aware keyboard editing and the formatting toolbar defined in §17.4. Long Source and lifecycle Markdown remain vertically scrollable through the exact final source line inside the primary editor viewport.

**Acceptance criterion:** common Markdown structure and emphasis can be authored through either keyboard/source editing or explicit toolbar actions without a plain-textarea experience; every toolbar action changes the same exact Markdown buffer and remains keyboard accessible; and the operator can scroll to, edit and save/cancel the final line of a long document without losing access to the document controls.

**Failure/negative behavior:** authoring ergonomics must not create rich-text/AST authority or expand into a generic IDE, repository editor, LSP/code-intelligence environment or multi-file workspace. A layout wrapper that clips/traps the CodeMirror scroller or makes lower document content unreachable is a functional editor failure, not a cosmetic defect.

### GW-FR-068-LIVE-SAFE-MARKDOWN-PREVIEW
<!-- order-requirement:GW-FR-068-LIVE-SAFE-MARKDOWN-PREVIEW -->

**Required behavior:** Preview renders the current browser-local Markdown buffer before or after save. Use the same safe presentation for both speakers, findings and drafts under §17.5.

**Acceptance criterion:** unsaved source changes can be inspected as rendered Markdown and the renderer has no mutation authority over the source.

**Failure/negative behavior:** the extension must not introduce a second Markdown renderer/source of truth or enable raw-content execution.

### GW-FR-069-EDITOR-STATE-CONTINUITY
<!-- order-requirement:GW-FR-069-EDITOR-STATE-CONTINUITY -->

**Required behavior:** document refresh, responsive presentation changes and Edit/Preview/Split transitions preserve the existing dirty/save/conflict contract and do not overwrite unsaved source. Responsive/layout recomposition must also preserve usable access to the active editor content and controls.

**Acceptance criterion:** external canonical changes surface as conflicts, successful saves synchronize cleanly, mode/layout changes do not clear or replace the active buffer, and changing supported viewport width does not make previously reachable source lines inaccessible.

**Failure/negative behavior:** editor lifecycle or query refresh must not silently reset a dirty buffer, manufacture a false clean/conflict state, or strand the active buffer behind a clipped/unsized layout region.



## 19. SOURCE authoring presentation

Normal Edit/Preview/Split presents exact operator SOURCE title/narrative and separately controlled metadata fields. Technical source is read-only full canonical revision inspection, not a duplicate authoring file. Dirty edits bind one exact expected SOURCE revision; refresh/external change exposes conflict without losing local text. Metadata remains unchanged unless explicitly admitted. No front-matter/H1 file recomposition or hidden merge.

### GW-FR-089-HUMAN-FIRST-WORKITEM-SOURCE-EDITOR
<!-- order-requirement:GW-FR-089-HUMAN-FIRST-WORKITEM-SOURCE-EDITOR -->

**Required behavior:** the SOURCE editor presents human title/narrative with separately controlled metadata.
**Acceptance criterion:** exact Markdown and identity/metadata survive refresh and admitted Save.
**Failure/negative behavior:** no free-text process identifiers or title/H1 machine inference.

### GW-FR-090-WORKITEM-BODY-CONFLICT-SAFETY
<!-- order-requirement:GW-FR-090-WORKITEM-BODY-CONFLICT-SAFETY -->

**Required behavior:** Save binds the exact selected SOURCE revision and upstream/Run identity.
**Acceptance criterion:** a stale external change refuses and preserves unsaved Markdown and metadata.
**Failure/negative behavior:** no implicit merge, source-file rewrite or draft loss.

## 20. Workbench composition

GW-DOC-WORKBENCH-UX-V3 owns placement. This concern owns exact Markdown **field** editing inside current/selected SOURCE/R1/R2/DESIGN/PLAN, independent read-only R3/Approval and terminal inspection. One role/revision owns the local Edit/Preview/Split buffer, guarded Save and typed freshness/refusal. No WorkItem documentation Git status/commit, global Documents/IDE destination, content AST authority or additional editor workflow exists; project authority and candidate Git remain independent.

