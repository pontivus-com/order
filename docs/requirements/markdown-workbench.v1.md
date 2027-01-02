# Markdown workbench extension

**Status:** Binding functional design  
**Canonical concern ID:** `GW-DOC-MARKDOWN-WORKBENCH`  
**Versioned concern ID:** `GW-DOC-MARKDOWN-WORKBENCH-V1`  
**Pyramid layer:** P3 functional requirements

## 1. Purpose

`GW-FR-005-LOCAL-WORKBENCH` in `GW-DOC-WORK-LIFECYCLE` already owns Order's general local-browser workbench requirement. This document does not replace or restate that concern.

This document owns only the **new operator interaction consequences of source-backed Markdown WorkItems**:

- presenting canonical WorkItem-source reconciliation/diagnostics in the existing queue;
- rendering the governed authoring catalog in the existing creation surface;
- viewing and editing the Markdown documents that define pre-signoff work;
- lifecycle-stage Markdown navigation;
- durable-intent handling when interactive clarification requires a Markdown/authority update;
- source/artifact freshness impact visibility;
- source-bound integration into the existing R3/sign-off review;
- the read-only boundary between editable Markdown and existing execution/candidate surfaces;
- terminal Markdown/result presentation for non-delivery investigation/audit completion;
- repository-local documentation location/status and explicit human-triggered Git persistence for governed WorkItem Markdown.

It does not own the generic queue, Run dialogue, artifact-proposal lifecycle, sign-off command, execution scheduler, validation semantics, candidate semantics, WorkItem-source identity/schema/reconciliation policy, lifecycle transitions, stage decision boundaries, technical architecture, persistence, or HTTP contracts. Those remain owned by `GW-DOC-WORK-LIFECYCLE`, `GW-DOC-WORK-ITEM-DOCUMENT-SYSTEM`, `GW-DOC-LIFECYCLE-CONTEXT`, `GW-DOC-VALIDATION-STANDARD-V1`, `GW-DOC-TECHNICAL-ARCHITECTURE` and `GW-DOC-CANONICAL-CONTRACTS`.

## 2. Operator model

The workbench presents one coherent WorkItem workspace over canonical Order state.

The operator works with two classes of material:

1. **governed Markdown documents** that define or record pre-signoff work and may be human-authored through the workbench when the owning lifecycle rules permit;
2. **implementation/runtime outputs** that are inspectable but are never directly editable through Order.

The primary interaction principle is:

```text
before sign-off: govern work through Markdown + lifecycle actions
after sign-off: inspect execution/validation/candidate state; do not edit production outputs
```

Order is therefore a governed Markdown workbench, not an IDE.

## 3. Queue and source operations

The queue remains the operator's entry point.

Each valid WorkItem row exposes enough information to decide what needs attention:

- title;
- work kind resolved from the pinned WorkItem schema under `GW-DOC-WORK-ITEM-DOCUMENT-SYSTEM`;
- project;
- lifecycle stage;
- lifecycle status/outcome where applicable;
- concerns;
- source health/freshness state when it is not current.

The queue provides an explicit **Refresh sources** action. That action invokes canonical reconciliation across the resolved WorkItem-document roots of the configured target repositories under `GW-DOC-WORK-ITEM-DOCUMENT-SYSTEM`; the UI does not scan or interpret files independently.

Source failures that cannot be represented as valid WorkItems remain visible through a queue-level diagnostics surface. At minimum it distinguishes:

- invalid source metadata/content;
- duplicate stable WorkItem identifiers;
- unsupported schema/version;
- missing source for a known WorkItem;
- project/schema/concern resolution failure.

A diagnostic identifies the source path and the actionable reason. Order must not hide an invalid source merely because it cannot construct a valid WorkItem row from it.

## 4. Governed WorkItem creation

`GW-DOC-WORK-ITEM-DOCUMENT-SYSTEM` owns the catalog-driven authoring choices and derived metadata. The local workbench requires **Project** selection first because that choice resolves the repository and project-local Order documentation root. It then renders the canonical kind/concern choices plus the title input; it does not maintain another option list or add free-text process identifiers.

Before creation, the workbench shows the selected project and resolved repository-relative documentation root. After the create command materializes/reconciles `<documentation-root>/<WorkItemId>/work-request.md`, the workbench opens that exact source for further authoring. Browser creation and repository-authored Markdown therefore converge on the same project-local source-backed workspace.

## 5. Markdown workspace

Opening a WorkItem exposes a document-oriented workspace rather than an undifferentiated artifact list.

The workspace presents the current package in lifecycle order where those documents exist:

```text
Work request
Research
Requirements
Solution design
Implementation plan
Readiness review
```

The workspace must make document identity and lifecycle ownership clear. Selecting a document exposes its current Markdown content and current/fresh/stale state.

The operator may edit only the Markdown surfaces explicitly permitted by §6. A historical document whose owning stage is downstream of the WorkItem's current lifecycle stage remains inspectable but read-only until that stage is validly reached again; the editor must not let lower-layer work outrun unresolved higher authority. Order does not provide arbitrary repository file browsing or arbitrary file editing.

## 6. Governed Markdown editing

### 6.1 Editable Markdown

The workbench permits direct operator editing of:

- the portable WorkItem source Markdown;
- current R1 Markdown;
- current R2 Markdown;
- current DESIGN Markdown;
- current PLAN Markdown;

Saving is an explicit operator mutation of the canonical Markdown document. Order performs an optimistic expected-hash check against the current bytes immediately before its atomic write; when the observed current hash differs from the loaded snapshot, the save is rejected without writing and the operator is shown the conflict.

A successful Save updates exact reviewed bytes and exposes affected freshness under `GW-DOC-CANONICAL-CONTRACTS` without selecting a phase. R3 readiness and signed implementation/candidate outputs remain read-only, except the exact human repair postimage under `GW-DOC-CANONICAL-CONTRACTS` §11.2. Phase controls, Run entry and template initialization follow `GW-DOC-WORKBENCH-UX`, `GW-DOC-WORK-LIFECYCLE` and `GW-DOC-CANONICAL-CONTRACTS`; this editor creates no separate path or ArtifactRef authority.

### 6.2 R3 independence

R3 Markdown remains read-only in the editor. Review and acceptance under `GW-DOC-CANONICAL-CONTRACTS` §11.2 use the Readiness surface exclusively.

### 6.3 Project authority outside the lifecycle-owned Markdown set

A project-owned Markdown authority file that is not the WorkItem source or the current R1/R2/DESIGN/PLAN artifact remains governed by the existing artifact-proposal/adoption mechanism. The Markdown workspace does not become an unrestricted project-authority editor.

### 6.4 No semantic-diff threshold

Order does not ask the operator or a model whether a saved byte change is "material enough" to ignore. Freshness and invalidation follow the canonical source/artifact identity rules owned elsewhere.

## 7. Markdown editor behavior

The editor must be clear and suitable for ordinary Markdown authoring.

It provides at minimum:

- the exact current Markdown text;
- a visible dirty/unsaved state;
- explicit Save and Cancel/Revert-to-loaded-content actions;
- save-conflict feedback when the loaded snapshot is no longer current;
- validation feedback when the edited WorkItem source no longer satisfies its canonical source/schema contract;
- read-only presentation for documents that are not editable under §6.

The editor must not transform the operator's Markdown into an alternate rich-text authority. For lifecycle Markdown and other wholly human-authored governed documents, the exact source being saved remains visible/editable. For the portable WorkItem source, the system-owned metadata envelope follows `GW-FR-087-WORKITEM-AUTHORING-OWNERSHIP` and `GW-FR-088-WORKITEM-METADATA-PRESERVATION`: ordinary authoring may present only the human-authored body while exact complete-file inspection remains available as a secondary technical surface.

Rendered Markdown preview and syntax-aware source editing are now part of the editor extension in §17. Code completion, repository-aware navigation and IDE-style editing remain outside the required behavior.

## 8. Interactive runs and durable intent

The existing interactive STAGE dialogue remains part of the WorkItem workspace.

The UI distinguishes transient conversation from durable Markdown authority.

When clarification materially changes originating intent under GW-DOC-WORK-ITEM-DOCUMENT-SYSTEM, present proposed exact source wording from the dialogue in the existing body-only Source editor for operator review/confirmation. Save uses the current complete-file expected hash and exact settled-owner fence under GW-DOC-CANONICAL-CONTRACTS §18/35.8; no automatic write or second editor. Show conflict/dirty state and preserve the selected phase. Permanent authority changes require separate consent.

The workbench must not silently copy a chat answer into Markdown or silently treat the answer as durable authority.

Non-authoritative conversation/evidence that does not change durable intent remains ordinary Run/RunEvent history and need not cause a Markdown write.

## 9. Freshness, blockers and recovery

The workbench explains lifecycle state in terms the operator can act on.

When a WorkItem or lifecycle document is stale/blocked, the UI exposes:

- the canonical state/classification returned by the daemon;
- which source/document is missing, changed or invalid where known;
- the lifecycle stage that currently owns recovery;
- the allowed next operator action, such as editing Markdown, refreshing sources, responding to a question, resolving project authority, rerunning the owning stage, or signing off.

The UI does not independently calculate return stages or invent recovery policy.

A generic "resume" action is insufficient when canonical state already identifies a specific unresolved source/document condition; the operator must be shown that condition.

## 10. Lifecycle package navigation

The operator can move between source, R1, R2, DESIGN, PLAN and R3 without searching a raw artifact list.

Each existing lifecycle document exposes at minimum:

- role/stage;
- current path;
- current/stale/read-only state;
- exact Markdown content;
- the editing action when allowed;
- the relevant conformance/readiness status available from canonical state.

This is an information-availability contract, not an always-visible metadata layout. The exact Markdown/document canvas is the primary Document-class content. Role/currentness/actions may remain in the document header; current path, WorkItem document directory, work kind, Project and Concerns are subordinate same-task orientation facts and, when present on the Document surface, use one specifically named details disclosure closed by default after the document rather than an always-open facts band before it. Git save state/action may remain compactly adjacent to the document action because it directly governs the document persistence task.

Raw ArtifactRef identity/hash information is not required for ordinary navigation. Where existing diagnostic surfaces expose it, it remains read-only and secondary to lifecycle/document navigation.

Run history, questions, evidence and artifact proposals remain inspectable from the WorkItem workspace and remain tied to their canonical Run/RunEvent records.

## 11. R3 and sign-off package review

The exact sign-off package, approval baseline, task display, package hash and explicit approval action remain owned by `GW-DOC-WORK-LIFECYCLE`, `GW-DOC-TECHNICAL-ARCHITECTURE` and `GW-DOC-CANONICAL-CONTRACTS`.

This extension adds two source-backed workbench behaviors to that existing surface:

- display whether the originating WorkItem source and R1/R2/DESIGN/PLAN/R3 Markdown package are current enough for sign-off;
- allow the operator to open those exact Markdown documents from the sign-off review without making package material editable in-place.

If the operator leaves sign-off to edit an editable Markdown document, the normal source/artifact freshness rules apply and the old ready/package identity is no longer presented as signable.

## 12. Execution, validation and candidate inspection

The execution/candidate inspection capability itself remains owned by `GW-FR-005-LOCAL-WORKBENCH`, `GW-DOC-EXECUTION-CONTROL-PLANE-V1` and `GW-DOC-VALIDATION-STANDARD-V1`.

This extension owns only the editor boundary: once a WorkItem is in EXECUTION, AWAITING_ACCEPTANCE or COMPLETE, the existing task/Run/validation/evidence/candidate surfaces remain inspection-only. Order exposes no Markdown-editor mutation action for candidate code, tests, configuration, patch/evidence bytes, RunEvents, Approval records, ExecutionTask state or SQLite/runtime state.

Signed lifecycle Markdown may remain inspectable, but changing it requires returning through the governed upstream lifecycle rather than editing signed bytes inside the execution view.

## 13. Investigation and audit completion

`INVESTIGATION` and `AUDIT` WorkItems may terminate without implementation under `GW-DOC-WORK-ITEM-DOCUMENT-SYSTEM`.

The terminal workbench view must present the evidence-backed result as successful non-delivery completion rather than as a failed or incomplete execution flow.

For an investigation, the operator can inspect the terminal finding/evidence.

For an audit, the operator can inspect the terminal verdict/findings/evidence.

The terminal view provides an explicit **Create linked remediation** action that lets the operator choose `CHANGE` or `DEFECT`. That action creates a distinct source-backed WorkItem in the same project through the normal authoring catalog and preserves the portable linkage required by the canonical WorkItem-source contract. Cross-project follow-up is created separately rather than overloading this remediation lineage. The action must not silently convert the completed investigation/audit into implementation work.

## 14. Repository-native Git history

Editing/saving Markdown and recording that documentation in Git are distinct explicit operator actions.

A normal editor **Save** writes the canonical document bytes to the selected repository working tree using the existing expected-hash protection. It does not silently create a Git commit.

When the WorkItem has repository documentation whose current bytes are not recorded at the current project `HEAD`, the workbench exposes **Save documentation to Git**.

That action:

- is explicitly human-triggered and is therefore not an automatic commit;
- applies only to the current WorkItem's canonical governed document set at the deterministic v3 WorkItem paths; pre-v3 ArtifactRefs may remain as immutable history but are not an alternate current-document commit surface;
- shows which governed document paths will be recorded before confirmation;
- creates one Git commit containing the exact current governed WorkItem documentation and no unrelated repository path;
- must not include unrelated staged changes or unrelated unstaged changes;
- never pushes, opens a pull request, merges or changes branches;
- reports the resulting commit or the exact failure;
- leaves the working-tree document bytes intact if the commit fails.

Documentation Git save is available only while the WorkItem remains pre-signoff (`IDEA`, Research, Requirements, Solution design, Implementation plan, Readiness review or Approval) and no Run for that WorkItem is currently active. It is unavailable in Implementation/Acceptance/Complete because those states treat the signed lifecycle package as inspection-only.

Order creates documentation commits only on an attached local branch and only when no merge/rebase/cherry-pick/revert/bisect/sequencer operation is in progress. A detached HEAD or in-progress Git operation is shown as an actionable repository-state blocker rather than being passed through as an unexplained commit failure.

Commit attribution comes from the selected repository's **repository-local Git identity** (`user.name` and `user.email`). Order does not invent an author identity and does not re-enable ambient system/global Git configuration merely to make a commit succeed. When the repository-local identity is absent, the workbench reports that exact blocker and the required repository setup; the documentation remains saved in the working tree and no commit is attempted.

The workbench exposes repository-document status separately from editor dirty state:

- **Unsaved edits** — browser buffer differs from the current working-tree document;
- **Saved to project, not Git** — working-tree bytes are current but differ from the current Git `HEAD`;
- **Saved to Git** — current governed WorkItem document bytes equal the bytes recorded at `HEAD`.

This distinction is required because a successful Markdown Save does not by itself create Git history.

The operator may create Git documentation commits throughout Research/Requirements/Design/Plan/Readiness work. Order does not require an automatic commit after every edit or every stage turn. Before Approval, however, the complete current source/lifecycle package must already satisfy the existing committed-baseline/sign-off rules, so an unsaved-to-Git WorkItem package is not signable.

Git save is a documentation operation, not implementation authority. It does not make a document conformant, promote a lifecycle stage, approve work or authorize execution.

### 14.1 Git-save placement

The Git status/action belongs to the selected WorkItem's Documents/workflow context rather than the global application toolbar.

- the Documents surface makes the resolved project-relative WorkItem directory available in the named document-details disclosure and keeps current Git status/action compactly adjacent to the governed document action; neither the directory nor a metadata fact band may precede the Markdown canvas;
- **Save documentation to Git** is a WorkItem-level secondary/primary mutation when repository changes exist, placed near document/workflow state rather than hidden in technical inspection;
- the confirmation/review material lists exact governed paths and uses Review/safety space when necessary;
- compact Context may mirror `Saved to Git` / `Not saved to Git`, but it must not become the only place from which the operator can understand or perform the operation.

## 15. Functional requirements

### GW-FR-020-WORKBENCH-SOURCE-OPERATIONS

**Required behavior:** the queue exposes current WorkItems plus canonical source reconciliation/diagnostic state and an explicit source refresh action.

**Acceptance criterion:** an operator can discover and act on valid, invalid, duplicate, missing, changed or unsupported WorkItem sources without inspecting Order's database or filesystem internals.

**Failure/negative behavior:** the browser must not perform an independent source scan/parser or hide source failures that prevent WorkItem materialization.

### GW-FR-021-MARKDOWN-WORKSPACE

**Required behavior:** a selected WorkItem exposes its source and lifecycle Markdown documents in lifecycle order through one document-oriented workspace.

**Acceptance criterion:** the operator can move directly among available WorkItem/R1/R2/DESIGN/PLAN/R3 Markdown without inferring the package from an undifferentiated ArtifactRef list.

**Failure/negative behavior:** the workspace must not become an arbitrary repository file browser.

### GW-FR-022-GOVERNED-MARKDOWN-EDITING

**Required behavior:** the operator can edit and explicitly save WorkItem/R1/R2/DESIGN/PLAN Markdown through their canonical mutation paths with stale-write protection and downstream freshness consequences. R3 is inspectable and revised through the stage Run. Accept findings uses the separate publication path under `GW-DOC-CANONICAL-CONTRACTS` §11.2.

**Acceptance criterion:** a save carries the loaded snapshot hash; if the daemon-observed current bytes no longer match that hash before the write effect, no write occurs and the operator receives a stale/conflict outcome. Successful Order writes are atomic and are followed by canonical refetch/reconciliation.

**Failure/negative behavior:** R3 readiness, signed material, historical assessments, production code/tests/configuration, candidate/evidence/runtime state and unrelated project authority remain outside direct editor Save.

### GW-FR-023-MARKDOWN-SOURCE-FIDELITY

**Required behavior:** the editor exposes and saves the exact Markdown source rather than an alternate rich-text representation.

**Acceptance criterion:** the operator can see the exact text being persisted and cancel/revert unsaved browser-local edits.

**Failure/negative behavior:** the UI must not introduce a parallel rich-text/AST source of truth or silently rewrite Markdown merely for presentation.

### GW-FR-024-LIFECYCLE-FRESHNESS-VISIBILITY

**Required behavior:** the workbench exposes canonical stale/blocked/current state and the owning recovery stage/action for source and lifecycle documents.

**Acceptance criterion:** when an edit or external change invalidates downstream work, the operator can see what became stale and which governed action is required next.

**Failure/negative behavior:** the UI must not independently infer return stages or present a generic resume action when the canonical state identifies a more specific blocker.

### GW-FR-025-DURABLE-INTENT-INTERACTION

**Required behavior:** interactive human clarification that materially changes durable intent is visibly separated from transient Run conversation and requires an explicit canonical Markdown/authority update before downstream progression may rely on it.

**Acceptance criterion:** operator confirms exact source wording through existing body Save, including current expected hash and draft invalidation consequences; the durable source and internally admitted owner retain that intent across provider/session loss. Cancel or conflict cannot silently authorize a write.

**Failure/negative behavior:** the workbench must not silently promote chat text into canonical intent or automatically rewrite WorkItem Markdown from conversational text.

### GW-FR-026-SOURCE-BOUND-SIGNOFF-INTEGRATION

**Required behavior:** the existing sign-off review integrates current WorkItem-source/package freshness and direct navigation to the exact lifecycle Markdown documents it depends on.

**Acceptance criterion:** the operator can inspect the source-backed Markdown package from the existing sign-off surface, and stale/changed source or lifecycle Markdown prevents that old package from remaining signable under the existing sign-off contract.

**Failure/negative behavior:** this extension must not create a second package-hash/task/approval representation, and editing package Markdown must not preserve the old readiness/approval identity.

### GW-FR-027-READONLY-EXECUTION-EDITOR-BOUNDARY

**Required behavior:** the Markdown workbench does not add editable production-output controls to the execution/candidate inspection surface already owned by the existing workbench/execution/validation concerns.

**Acceptance criterion:** signed/lifecycle Markdown and execution evidence remain inspectable under their existing owners while no editor mutation is offered for candidate code/tests/configuration, patch/evidence bytes, validation events, approvals, task state or runtime persistence.

**Failure/negative behavior:** the Markdown editor must not become a production-code or runtime-state editor after sign-off.

### GW-FR-028-NONDELIVERY-TERMINAL-VIEW

**Required behavior:** completed investigations and audits are represented as evidence-backed terminal results even when they create no implementation work.

**Acceptance criterion:** the operator can inspect the final finding/verdict/evidence and, where remediation is desired, create a separately governed linked CHANGE/DEFECT.

**Failure/negative behavior:** the workbench must not force investigation/audit results into DESIGN/PLAN/EXECUTION merely to obtain a successful terminal UI state.

### GW-FR-029-NO-IDE-SCOPE

**Required behavior:** Order's editable surface is bounded to governed Markdown authoring described by this document.

**Acceptance criterion:** ordinary repository implementation files remain inspectable only where existing evidence/candidate surfaces require it and are never exposed as editable workbench documents.

**Failure/negative behavior:** no generic file explorer/editor, IDE workspace, production-code mutation path or repository-wide save operation is introduced.

### GW-FR-062-EXPLICIT-DOCUMENTATION-GIT-SAVE

**Required behavior:** the workbench provides an explicit human-triggered operation that records only the current WorkItem's governed Markdown paths in the selected project's Git history.

**Acceptance criterion:** unrelated staged/unstaged repository changes are excluded; the resulting commit is visible; no push/PR/merge occurs.

**Failure/negative behavior:** editor Save must not silently commit, and documentation commit must not sweep unrelated working-tree/index state into the commit.

### GW-FR-063-DOCUMENTATION-GIT-STATUS

**Required behavior:** the workbench distinguishes unsaved browser edits, repository-working-tree document changes and documentation already recorded at Git `HEAD`.

**Acceptance criterion:** the operator can tell whether the current WorkItem package exists only in the editor, only in the working tree, or durably in Git without using a shell.

**Failure/negative behavior:** one generic `Saved` state must not imply Git persistence when only working-tree bytes were written.

### GW-FR-071-DOCUMENTATION-GIT-ELIGIBILITY

**Required behavior:** explicit documentation Git save is available only for a pre-signoff WorkItem with no active Run, on an attached local branch, with no in-progress Git operation and with a committable canonical WorkItem document set.

**Acceptance criterion:** Implementation/Acceptance/Complete, detached HEAD, active Run and merge/rebase/cherry-pick/revert/bisect/sequencer states present a specific blocker and perform no Git commit.

**Failure/negative behavior:** the browser must not treat a generic Git process failure as the normal eligibility mechanism or permit documentation commits to mutate signed/historical package state during Implementation/Acceptance/Complete.

### GW-FR-072-REPOSITORY-LOCAL-GIT-IDENTITY

**Required behavior:** automated documentation commits use the selected repository's explicit repository-local Git `user.name` and `user.email` and expose missing identity as an actionable blocker.

**Acceptance criterion:** the commit author/committer is attributable without depending on Order-disabled ambient system/global Git configuration, and missing identity causes no commit side effect.

**Failure/negative behavior:** Order must not fabricate an identity, silently fall back to host/user/hostname-derived identity, or require the operator to re-enter author information for every documentation commit.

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
- automatic/background commit, push, PR, merge or deployment controls; the explicit path-scoped documentation commit in §14 is the only Git-write interaction added by this concern;
- WebSocket/SSE/provider token streaming;
- a second browser state store;
- user-defined WorkItem kinds or lifecycle stages.

## 17. Downstream design obligations

`GW-DOC-TECHNICAL-ARCHITECTURE` and `GW-DOC-CANONICAL-CONTRACTS` must resolve, without changing the behavior above:

1. one canonical Markdown source/catalog parser and one filesystem effect owner for repository-local WorkItem files;
2. the source/document query, optimistic-save, documentation-Git-status and exact path-scoped commit command contracts;
3. directly human-editable ArtifactRef roles through PLAN and phase-preserving Save with exact freshness consequences;
4. exact source diagnostics/reconciliation query behavior;
5. catalog/project/concern query behavior for controlled creation;
6. source-bound sign-off package representation;
7. kind-aware non-delivery terminal outcomes without new lifecycle stages;
8. the read-only execution/candidate presentation using existing canonical Run/RunEvent/EvidenceRef/ExecutionTask state;
9. a UI decomposition that does not accumulate these new responsibilities into `ui/src/app.tsx`;
10. implementation that rejects DB-only source bypass, stale overwrite and signed/code-editor mutation, with correct source/lifecycle invalidation; Order repository verification follows `GW-DOC-AGENT-OPERATING-RULES`;
11. project-first authoring, resolved repository-local document path presentation, and Git status/commit behavior that cannot include unrelated repository changes.

## 17. Functional addendum — exact-source Markdown editor extension (2026-11-13)

The governed Markdown workspace remains source-authoritative. This addendum improves the authoring and reading experience without changing what is canonical, editable, signable or persisted.

### 17.1 Operator outcome

A governed Markdown document must feel like a proper document-authoring surface rather than a plain multiline form field.

For every editable WorkItem/R1/R2/DESIGN/PLAN document:

- the operator edits the exact Markdown source;
- Markdown structure is visually distinguishable while editing;
- ordinary Markdown authoring actions such as list continuation, undo/redo, search and selection behave as expected;
- the rendered document can be inspected without leaving the selected lifecycle document;
- Save, Cancel, conflict handling, dirty-state admission and expected-hash semantics remain unchanged.

Signed material and historical assessments remain read-only under the existing lifecycle rules.

### 17.2 Canonical-source invariant

The canonical Markdown repository file remains the only persisted document authority.

For lifecycle documents and other wholly human-authored Markdown, the editor buffer is the exact complete source string.

For the portable WorkItem source, the ordinary editor buffer may be the human-authored body defined by `GW-DOC-WORK-ITEM-DOCUMENT-SYSTEM` §15. In that case Order composes the saved canonical file from:

- the current validated system-owned metadata envelope, preserved unchanged; and
- the exact current human-authored body buffer.

The complete recomposed file, not an editor AST or hidden browser model, is hashed/persisted/reconciled as the canonical source. Exact complete-file inspection remains available through a secondary technical/source disclosure.

The editor may maintain ephemeral browser-local editor state for cursor, selection, undo history, syntax tree or viewport state, but:

- that state is never persisted as document content;
- it is never signed, hashed or submitted instead of Markdown;
- it must not silently normalize or reserialize untouched Markdown/body content;
- body-only WorkItem editing must not silently regenerate or normalize the preserved metadata envelope.

Switching between document presentation modes must not alter the active authoring buffer.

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

The existing optimistic expected-hash save contract remains authoritative.

While an editable document has unsaved browser-local changes:

- server/query refresh must not overwrite the source buffer;
- a changed canonical hash is surfaced through the existing conflict state;
- switching Edit/Preview/Split does not clear dirty state;
- Cancel restores the loaded source snapshot;
- Reload current replaces the buffer only through the explicit existing conflict-recovery action.

A successful save updates the loaded source baseline and keeps the editor synchronized with the canonical refetched bytes without producing a false external-conflict state.

### 17.7 Cross-application reference finding

A prior Markdown-document editor implementation was inspected as an architectural reference. Its reusable lesson is ownership-oriented rather than technological:

- one cohesive hook owns editor mount/destroy and external-value synchronization;
- the feature surface owns feature-specific toolbar/actions;
- editor mechanics are separated from wire/domain persistence.

Order adopts that ownership pattern.

Order does **not** adopt the Legal application's Markdown parse/serialize approach because Order's stricter source-fidelity contract requires the exact Markdown source string itself to remain continuously authoritative.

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

**Required behavior:** editable governed Markdown uses a syntax-aware source editor over the exact human-authored Markdown authority: the complete file for wholly human-authored documents and the body region for a WorkItem source whose metadata envelope is system-owned under `GW-FR-087-WORKITEM-AUTHORING-OWNERSHIP`.

**Acceptance criterion:** the operator authors exact Markdown text with syntax-aware ergonomics; Save persists the exact authored text and, for WorkItem body editing, recomposes it with the unchanged validated metadata envelope into the one canonical repository source.

**Failure/negative behavior:** the editor must not persist, sign or substitute an AST/rich-text/editor-state representation for Markdown, normalize untouched author content, or silently mutate WorkItem metadata while saving a body edit.

### GW-FR-066-DOCUMENT-EDIT-PREVIEW-MODES

**Required behavior:** governed Markdown supports Edit and Preview, plus Split where sufficient width exists, without changing the selected document or source buffer.

**Acceptance criterion:** mode changes preserve dirty/conflict/save state; Preview renders the current in-memory buffer; Split keeps both source and rendered document usable.

**Failure/negative behavior:** presentation-mode switching must not save, normalize, discard or replace Markdown.

### GW-FR-067-MARKDOWN-AUTHORING-ERGONOMICS

**Required behavior:** the source editor provides syntax highlighting, soft wrapping, undo/redo, search/replace, Markdown-aware keyboard editing and the formatting toolbar defined in §17.4. Long Source and lifecycle Markdown remain vertically scrollable through the exact final source line inside the primary editor viewport.

**Acceptance criterion:** common Markdown structure and emphasis can be authored through either keyboard/source editing or explicit toolbar actions without a plain-textarea experience; every toolbar action changes the same exact Markdown buffer and remains keyboard accessible; and the operator can scroll to, edit and save/cancel the final line of a long document without losing access to the document controls.

**Failure/negative behavior:** authoring ergonomics must not create rich-text/AST authority or expand into a generic IDE, repository editor, LSP/code-intelligence environment or multi-file workspace. A layout wrapper that clips/traps the CodeMirror scroller or makes lower document content unreachable is a functional editor failure, not a cosmetic defect.

### GW-FR-068-LIVE-SAFE-MARKDOWN-PREVIEW

**Required behavior:** Preview renders the current browser-local Markdown buffer before or after save. Use the same safe presentation for both speakers, findings and drafts under §17.5.

**Acceptance criterion:** unsaved source changes can be inspected as rendered Markdown and the renderer has no mutation authority over the source.

**Failure/negative behavior:** the extension must not introduce a second Markdown renderer/source of truth or enable raw-content execution.

### GW-FR-069-EDITOR-STATE-CONTINUITY

**Required behavior:** document refresh, responsive presentation changes and Edit/Preview/Split transitions preserve the existing dirty/save/conflict contract and do not overwrite unsaved source. Responsive/layout recomposition must also preserve usable access to the active editor content and controls.

**Acceptance criterion:** external canonical changes surface as conflicts, successful saves synchronize cleanly, mode/layout changes do not clear or replace the active buffer, and changing supported viewport width does not make previously reachable source lines inaccessible.

**Failure/negative behavior:** editor lifecycle or query refresh must not silently reset a dirty buffer, manufacture a false clean/conflict state, or strand the active buffer behind a clipped/unsized layout region.



## 19. WorkItem source authoring presentation addendum (2026-11-13)

This section owns only the editor/presentation consequence of `GW-DOC-WORK-ITEM-DOCUMENT-SYSTEM` §15.

### 19.1 Normal authoring surface

When Source is selected for a WorkItem, the ordinary Edit/Preview/Split experience presents the human-authored Markdown body, beginning with the canonical H1.

The machine metadata envelope is not rendered as ordinary prose and is not placed in the normal formatting/editing surface.

A secondary **Technical source** or equivalent disclosure provides exact complete-file inspection for diagnostics/audit. That disclosure is not a second editable authority.

### 19.2 Save and conflict behavior

Body-only editing retains the existing expected-hash/conflict contract against the **complete canonical file**.

A save succeeds only when the loaded complete-file identity is still current. Order then combines the unchanged validated metadata envelope with the exact body buffer and persists/reconciles that full file.

If the metadata envelope or body changed externally while the buffer was open, the operator receives the normal conflict/reload path; Order does not merge hidden metadata changes into an old body buffer silently.

### GW-FR-089-HUMAN-FIRST-WORKITEM-SOURCE-EDITOR

**Required behavior:** the normal WorkItem Source editor presents the human-authored Markdown body rather than machine metadata while preserving exact complete-file inspection and canonical single-file persistence.

**Acceptance criterion:** an operator can read/edit the originating request without seeing/editing strict JSON metadata in the ordinary authoring canvas, and the repository file remains fully portable and inspectable.

**Failure/negative behavior:** hiding metadata visually must not create an invisible second source, weaken exact-file conflict detection, or make the complete canonical file unavailable for technical inspection.

### GW-FR-090-WORKITEM-BODY-CONFLICT-SAFETY

**Required behavior:** body-only editing uses complete-file optimistic identity so external metadata/body changes cannot be overwritten by a stale editor buffer.

**Acceptance criterion:** any external change to the canonical WorkItem source after load causes conflict/reload rather than silent recomposition over newer bytes.

**Failure/negative behavior:** the body editor must not compare only body text/hash or preserve stale metadata after the canonical source changed.



## 20. Workbench composition

The Markdown authority/editing semantics in this document are independent of Workbench placement. `GW-DOC-WORKBENCH-UX-V2` owns how canonical documents are composed into the WorkItem interface.

- Work request Markdown is the primary document material of the **Work request** workflow step.
- R1, R2, DESIGN and PLAN Markdown are governed document material of **Research**, **Requirements**, **Solution design** and **Implementation plan** respectively.
- current R3 Markdown is read-only material of **Readiness review**; the stage Run supplies its assessment and revisions, except the exact human repair postimage admitted under `GW-DOC-CANONICAL-CONTRACTS` §11.2.
- signed lifecycle Markdown is inspectable as read-only package material inside **Approval** and from reached historical workflow steps.
- execution remains inspection-only under §12.
- direct-edit, expected-hash, freshness, invalidation, Git-save, exact-source and conflict semantics remain owned here.

The Workbench does not require a global **Documents** destination. Document navigation is fulfilled through the owning workflow step and a compact local selector only when that step contains multiple relevant materials.

A proposal affecting governed Markdown remains an explicit proposal/adoption interaction. `GW-DOC-WORKBENCH-UX-V2` owns its in-context review placement; this document owns the distinction between transient dialogue and durable canonical Markdown.
