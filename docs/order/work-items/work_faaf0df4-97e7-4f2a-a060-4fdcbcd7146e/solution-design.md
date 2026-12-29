<!-- Order template: change-design-v2; authority: GW-DOC-LIFECYCLE-CONTEXT-V2, GW-DOC-TECHNICAL-ARCHITECTURE-V2, GW-DOC-LIFECYCLE-CONTEXT, GW-DOC-TECHNICAL-ARCHITECTURE, GW-DOC-CANONICAL-CONTRACTS, GW-DOC-WORK-LIFECYCLE, GW-DOC-WORKBENCH-UX, GW-DOC-WORKBENCH-COMPONENT-ARCHITECTURE, GW-DOC-WORKBENCH-THEME, GW-DOC-MARKDOWN-WORKBENCH, GW-FR-221-READINESS-REVIEW-HIERARCHY, GW-FR-242-DIALOGUE-REPLY-CONTEXT, GW-DOC-TECHNICAL-DECISIONS, GW-DOC-WORK-ITEM-DOCUMENT-SYSTEM, GW-DOC-INSTALLATION-READINESS, GW-DOC-MINIMUM-CHANGE, GW-DOC-SPECIFICATION-STANDARD, GW-FR-068-LIVE-SAFE-MARKDOWN-PREVIEW, GW-FR-207-PROPOSAL-AUTHORITY-BOUNDARY, GW-FR-096-LIFECYCLE-AUTHORITY-DISPOSITION, GW-FR-098-READINESS-AUTHORITY-TOPOLOGY-REVIEW, GW-FR-011-VERSIONED-AUTHORING-SCHEMAS, GW-FR-082-REPOSITORY-AND-DOCUMENT-CONTINUITY -->
# Solution design — Conversational Readiness and Markdown in chat

**Design for review** · [Request](work-request.md) · [Research](research.md) · [Requirements](requirements.md) · [Implementation plan](implementation-plan.md) · Source baseline `a36c2622`

The [solution design addendum and implementation tasks](solution-design-addendum.md) extend CR4–CR5 to cover requirement registration, dependency updates and review against the original requested scope. GW-DOC-CANONICAL-CONTRACTS §37.4 distinguishes document validation from executable admission.

Readiness shows **one Markdown document, one conversation and one Accept findings action**. The conversation can change the document. One click incorporates every finding shown at that moment into all relevant documents and starts a fresh review. The operator can keep asking questions, including after a review with zero findings.

## Requirement-to-solution map

| Operator need | Design decision | Proof |
|---|---|---|
| CR1 Read Markdown throughout chat | One safe rendering path for both speakers and previews | V1 |
| CR2, CR6 See every finding | One complete section with supporting evidence separate | V2 |
| CR3 Refine the assessment | A replacement supersedes the whole revision | V3 |
| CR4 Incorporate every displayed finding once | Bind acceptance to the complete revision, including registration under GW-FR-096-LIFECYCLE-AUTHORITY-DISPOSITION and GW-FR-207-PROPOSAL-AUTHORITY-BOUNDARY | V4–V5 and addendum checks 1–2 |
| CR5 Remain in Readiness | Independently reassess scope, coverage and evidence timing against the source. Keep Advance separate. | V6 and addendum checks 3–4 |
| CR7, CR8 Continue existing work | Convert outside Order before switching versions | V2, V7 |

## Canonical owner/affected boundaries

The stable owners below govern this change. Retain the authoring template pins in the header. GW-DOC-TECHNICAL-DECISIONS governs full document proposals and exact Git-derived diffs. GW-DOC-MINIMUM-CHANGE and GW-DOC-SPECIFICATION-STANDARD S7 bound the design. No execution or migration is authorized by this document.

- **Interaction** — GW-DOC-WORKBENCH-UX §§5.6, 9 and 14.6, GW-FR-221-READINESS-REVIEW-HIERARCHY and GW-FR-242-DIALOGUE-REPLY-CONTEXT own attention, findings and dialogue. GW-DOC-WORKBENCH-COMPONENT-ARCHITECTURE and GW-DOC-WORKBENCH-THEME own composition and typography. GW-DOC-MARKDOWN-WORKBENCH and GW-FR-068-LIVE-SAFE-MARKDOWN-PREVIEW govern exact source and safe preview.
- **Authority** — GW-DOC-WORK-LIFECYCLE and GW-DOC-LIFECYCLE-CONTEXT own human progression and the boundary between a proposed edit and a new upstream decision. GW-DOC-TECHNICAL-ARCHITECTURE owns dependency direction.
- **Publication** — GW-DOC-CANONICAL-CONTRACTS §§10–12 and 37.2 govern revision identity, complete-set consent, publication, recovery and the independent successor. §31 and GW-FR-011-VERSIONED-AUTHORING-SCHEMAS govern the delivery template. GW-DOC-TECHNICAL-ARCHITECTURE §7 and GW-FR-082-REPOSITORY-AND-DOCUMENT-CONTINUITY govern standalone conversion.

## Existing capability/reuse, behavior to replace, and necessary new concepts

| Observation at the baseline | Correction |
|---|---|
| `ActivityWorkspace.tsx` renders questions and final replies through Markdown, user replies as text and working drafts through `pre`. | Move message-body rendering to the existing dialogue primitive. Replace the draft's code container with the same Markdown presentation. |
| `ReadinessWorkspace.tsx` scans selected headings. The observed six findings were under “Readiness verdict” while “Adversarial findings” contained dependency tables. Repair content is displayed through `pre`. | Give the findings prose a stable location in the R3 draft. Render its complete body and readable document previews. |
| A pending ordinary R3 draft can prevent a repair request. The current button sends fixed text instead of the operator's instructions. | Let the existing conversation revise one R3 draft containing the findings and exact proposed edits together. Remove the separate request, justification and reject controls for this form. |
| `submitReadinessRepair` retires the producing Run after one document. | Settle all members of one accepted revision before retiring that Run. Reuse the admitted independent start. |

Existing proposal, intent and decision histories bind the complete assessment, document edits, registration, revalidation, consent and settlement proof. Findings have no individual records, status, severity or independent lifecycle.

## Technical requirements/architecture

### What the operator reads

Use the current Review surface. Keep the findings document in the reading area, **Accept findings** immediately after it, and the existing transcript and composer available in the same workspace. Keep the workflow's **Advance** in its existing location. On narrow screens use the same reading order with a single composer. Keep the current question visible when an answer is required.

The following is an example of the actual rendered document.

> ### Findings
>
> #### 1. Verify recovery before the upgrade
>
> The plan checks whether services start. It does not establish that the data can be restored if the upgrade fails.
>
> **Proposed change** — Add a restore check before the first change to the cluster and record its result.
>
> **Affected documents** — Requirements and Implementation plan.
>
> #### 2. Keep the upgrade together
>
> The last task starts from a baseline that lacks the changes made by the preceding tasks.
>
> **Proposed change** — Keep the dependent changes and their final verification in one task.
>
> **Affected document** — Implementation plan.

Use ordinary headings, short paragraphs and emphasis. Put citations, hashes, paths and diagnostic tables in supporting evidence. Make each affected document's exact proposed text and existing change inspection available before acceptance. Retain the full governed review separately. A zero assessment says **No current findings. You can continue the conversation.** It has no acceptance action.

### Markdown throughout chat

1. In `primitives/WorkbenchDialogue.tsx`, make `WorkbenchDialogueMessage` take the original message string and render it once through the existing Astryx `Markdown` component. Keep sender, timestamp and controls outside the Markdown. In `ActivityWorkspace.tsx` pass operator text, agent questions and responses through this path for every stage, including historical attempts. Keep the composer, draft identity and submission text unchanged.
2. Use the same renderer settings for findings and complete Markdown proposals. Keep `DocumentChangeView` for explicit change inspection. Only intentional code, literal source inspection, diffs and raw evidence use code styling. Ask the reviewer to emit ordinary Markdown prose without enclosing the response in a code fence, indenting entire paragraphs as code or serializing the provider envelope into chat. Never strip legitimate fences or rewrite stored content to improve display.
3. Use the existing prose width, start alignment and theme tokens. Give heading levels distinct sizes, separate paragraphs and list items, preserve nested lists, quotes, emphasis, links, inline code and tables. Wrap long prose and URLs within the bubble. Confine horizontal scrolling to wide tables and code blocks. Use the renderer's safe link and HTML policies for both senders. No injected HTML or execution of embedded content.
4. In `src/core/work-item-source.ts` own the current schema catalog and R3 section validation. Move only the pure top-level Markdown span calculation from `DocumentChangeView.tsx` into a browser-safe lower owner using the existing Markdown language parser. Both change inspection and R3 selection consume it. The daemon validates before admission and the browser takes the same source slice. No UI dependency enters core. Apply GW-DOC-CANONICAL-CONTRACTS §31 to both. Keep the review and proposed documents as exact strings.

### Authority and version selection

Use catalog membership and stage template identity for the applicable current kind. In `authority.ts`, `stage-prompt.ts`, `stage-settlement.ts` and `execution.ts` remove delivery behavior selected by a v2 suffix. The new delivery pins retain the existing R2 ledger and PLAN checks. Resolve all declared material through the selected project authority and include applicable upstream dependencies. Reject missing refs before invocation. A newer schema does not promote a draft or change the original approval.

## Contracts/state/data-flow changes

### Chat → current revision

Keep `ActivityComposer` and the existing Run input endpoint. Send ordinary conversation with a null request reference and answers with the exact required question reference. `stage-feedback.ts` supplies the conversation to the reviewer. The prompt requires a complete replacement R3 proposal whenever the assessment changes, including an explicit empty result. A clarifying question or an explanation alone keeps the previous revision. An answer can later add findings even after zero.

Use the §11.2 assessment on the existing R3 proposal. The displayed document and proposed edits belong to one revision. One document may address several findings and one finding may affect several documents. The reviewer must account for every displayed finding. Clarify missing information in the existing conversation before acceptance. Never offer a partial set or derive a clean result from missing edits.

The daemon validates one coherent response against the captured turn. Use the existing proposal identity and supersession chain. Core selects the latest applicable revision across the admitted linked lineage. The browser keys the displayed text, previews and button to that same proposal and sequence. Discard late observations. Suspend acceptance during a turn, unresolved question, unsent instructions, changed base or missing observation. A settled explanation preserves eligibility after fresh checks. An invalid replacement keeps the earlier text for inspection only.

The provider must account for every displayed finding in the proposed texts, remove superseded changes and preserve unrelated bytes. Exact tuple and digest checks prove which bytes were reviewed. They cannot prove the meaning of prose. Keep full previews available alongside the findings, with no second confirmation. On a request for clarification, preserve the visible review and continue in the same chat. A clean assessment uses an OPEN proposal turn so further dialogue remains possible.

### Accept findings → documents

Use one strict readiness-repair command, including for a single target. Bind the WorkItem, Run, expected event and decision sequences, source hash, selected proposal id and digest of the entire stored proposal. Record the explicit action against that revision as consent. Preserve the actual conversation as evidence without inventing a human justification.

Core checks complete membership, unique paths, owners and current bases in Research, Requirements, Solution design and Implementation plan order. Ordinary R2 acceptance and R3 correction share the addendum's registration and coverage checks. Include the exact manifest diff and any revalidation in the reviewed revision. Keep source intent and configuration outside GW-DOC-CANONICAL-CONTRACTS §37.2 with their existing owners.

In `stage-settlement.ts` revalidate under the existing WorkItem and repository guards. Hold exclusion for every affected path in stable path order. Check the complete set before the first effect. Persist consent and one set-scoped adoption intent in one SQLite transaction. Bind each member's base, mode and postimage digest to the original proposal. Identify each member by proposal id and role. In `proposal-publication.ts` use the existing shell writer and staging custody per member. Keep the original intent open until every postimage is proved. File writes are sequential and may be partially visible on disk.

Resolve the combined package in `authority.ts` before writing and again after readback. Retain unchanged outputs with unchanged dependencies. For a changed closure, revalidate the existing bytes, retain the prior proof and bind a fresh output and proof without rewriting the file. Refuse invalid combinations before the first write. Recheck at settlement to catch drift.

Use GW-DOC-CANONICAL-CONTRACTS §§11–12 for the sole settlement transaction. Extend `DraftHeadInput` in `stage-admission.ts` with the existing WorkItem decisions. `run-history.ts` supplies the admitted linked events and decisions. Use the same core decision for browser observation, cancellation, Save, live publication, restart, feedback and approval. A missing or inconsistent observation cannot release custody. Keep one producer identity across linked attempts. Ordinary disposition identifies one adopted document. The set receipt closes only the correction intent.

In `runtime.ts`, resolve the durable claim from the producer's ordered edits and registration across the full lineage. Claim all affected document, source and manifest paths in stable order under WorkItem exclusion. Only reconciliation of this exact intent may re-enter its durable claim. Publish changed documents in dependency order and the manifest last. Preview each document against its exact ArtifactRef and the manifest against the retained base. No per-member write command.

### Settlement → reassessment → continued chat

The existing continuation link inherits a dialogue. Reusing it would bias an independent review. Use the receipt reference in GW-DOC-CANONICAL-CONTRACTS §§10–11.2 to distinguish a missed start from an admitted successor. In `stage.ts`, extend `recoverStageContinuation` to consume an eligible receipt through the existing independent start and `insertStageRunWithEntry`. Resolve the predecessor through consent, including when an earlier linked Run authored the proposal. Only the original phase decision supplies the epoch.

The existing coordinator tick calls this owner after publication reconciliation on ready roots. Cold recovery first drains interrupted activity. Do not start a reviewer inside the file writer, HTTP request, observation or startup scan. A retry observes or consumes the same entitlement. After admission use normal Run recovery. Keep the conversation readable across attempts, without submitting old input or replaying prior conclusions to the fresh reviewer.

`WorkItemWorkspace.tsx` follows the new attempt through the existing observation queries. `ReadinessWorkspace.tsx` shows application and review progress separately. An empty assessment leaves R3 interactive. `ActivityWorkspace.tsx` submits a phase decision only on explicit workflow action. Advance publishes the current R3 assessment through the ordinary path and never applies pending edits implicitly. Preserve existing Return, Save, Git and sign-off ownership.

## Decisions/rationale/rejected alternatives

- One Markdown section keeps the authoritative wording and reading order. Per-finding widgets would duplicate the document and introduce identity problems when chat merges or removes findings.
- A reviewed proposal carries exact changes. Asking the provider to invent edits after acceptance would authorize unseen content. Repeating the single-target command would retire the Run after the first write.
- The daemon owns reassessment because browser refresh or disconnection must not lose or duplicate the next attempt. Prior messages stay inspectable without preloading a fresh reviewer with a preferred conclusion.

## Compatibility/preservation

### External conversion of existing WorkItems

Under GW-DOC-TECHNICAL-ARCHITECTURE §7, use a separately invoked Bun tool in `scripts/convert-work-items.ts`. The existing release archive includes tracked scripts. Invoke it from the matching staged release outside the application, with writers stopped. Only the tool interprets retired WorkItem schemas and event shapes. It consumes current pure validators and existing filesystem/SQLite primitives. No launcher, daemon, ordinary CLI, browser or installer imports it. Verify that removing the script leaves current-format installation and operation functional.

The existing installer conversion entry point owns installation layout and configuration only. Preserve that division for older external document roots. Convert WorkItem content at its verified source location first, then allow the installer to relocate the validated bytes. Neither owner repeats the other's work. A failed installation leaves the stopped original snapshot recoverable. Never start the predecessor against converted state.

1. **Inventory.** With writers stopped, enumerate all configured project roots, deterministic WorkItem directories, archive markers and matching installation records. Compare by project and WorkItem id. Report missing, conflicting or duplicate sources. Inventory all items, including this WorkItem. Preview the changes without modifying authoritative inputs. Resolve pending writes and active signed execution under the predecessor before cutover.
2. **Prepare.** Save recoverable originals and exact digests, modes and locations outside productive discovery. Stage converted copies separately. Map Change and Defect v1/v2 to the corresponding v3 pin and Investigation and Audit v1 to their current v2 pins. Verify already current items without rewriting them. Preserve source identity, body, kind, archive state and existing stages. Never create missing stage results. Use original template semantics to place content under current headings, resolve material references and validate all current structures and task bindings. Refuse ambiguous mappings or missing decisions without inventing content.
3. **Recover the review.** For the observed AWB layout carry the six numbered verdict descriptions into Findings in source order. Preserve the verdict, other sections and concurrency tables separately. Preserve substantive details and original evidence. Check source-to-output coverage, including fenced content. Do not assume a particular count for other reviews. A converted document is readable material. It cannot supply a live correction command. Obtain current assessed edits through the existing R3 conversation.
4. **Preserve history.** Keep signed packages, original event streams, snapshots and exact historical proofs immutable. Use the verified historical base and Git for old patch evidence. Retain original single-target consent and receipts as evidence only. A current inspection copy identifies its original by WorkItem, Run, event and digest. Preserve message order, authorship and exact text. Never construct a new accepted set or replay an old decision. Recompute current document identities and dependencies through normal discovery and validation. Changed material loses prior eligibility for sign-off. Leave completed work closed.
5. **Switch and verify.** Apply GW-DOC-INSTALLATION-READINESS §6. The tool records original and expected digests for each replacement and the stopped installation snapshot. Verify all prospective files and current readback before activation. Replace guarded files and settle the matching current state under exclusive custody. On retry skip exact converted material, continue only from exact originals and stop on foreign bytes. Restore from retained originals only where custody is proved. Reconcile the full inventory with the application running without the tool. Resume ordinary use only after successful reconciliation.

## Failure behavior

| Observation | Required result |
|---|---|
| Incomplete answer, malformed section or proposal exceeds existing limits | Retain the last complete document as history. Identify the failed update and allow a new turn. Never truncate an accepted set. |
| New message races acceptance, authority changes or another editor changes a target | Refuse stale acceptance before publication. Refresh the exact material and preserve the conversation. |
| Disconnect or restart after a partial write | Reconcile the original intent. Verify already published members, finish only proved original bases and stop on foreign changes. Keep uncertain inspection recoverable. Never overwrite a foreign edit or report partial success as complete. |
| Settlement succeeded but starting or running the next review failed | Show “Changes applied. Review incomplete.” Retry only the review through existing Run recovery. Never reapply the edits. |

## Validation obligations

These are proposed behavioral oracles, not executed evidence.

| Proof | Observable result |
|---|---|
| V1 | In R3 and another stage, send and receive Markdown containing headings, emphasis, nested lists, quotes, links, a table, inline code and fenced code. Inspect semantic elements, readable wrapping, safe links and preserved literal code in current and historical chat. Verify prose previews use body typography and raw source remains exact. |
| V2 | With the converter absent, refuse the old layout without mutation. Convert separately and reopen in the current application. All six descriptions appear once, supporting tables remain accessible and a fenced heading cannot cut the section short. Repeating conversion changes nothing. Missing, empty and duplicate sections cannot establish zero. |
| V3 | Start with five findings. Chat adds one, then consolidates or removes two. See six then four with obsolete changes withdrawn. Explanations preserve the revision. A required question keeps its precise binding. Incomplete changes for even one finding prevent partial acceptance. A stale revision cannot be applied. |
| V4 | One acceptance incorporates all four displayed findings across exactly the reviewed documents, including a shared target and a cross-document change. Verify exact bytes, mode, receipt membership and dependencies, including unchanged dependents. No phase change, Git commit or sign-off. |
| V5 | Interrupt after the first file, restart and repeat the original request. Prove one settlement and one successor. Repeat with foreign bytes, missing observations and a lost response. No overwrite, duplicate publication or invented completion. |
| V6 | Interrupt after settlement before start, then after successor admission. Recover one successor without another write. Reassessment yields zero. Ask another question and obtain two findings. Accept and reassess again. R3 stays open until explicit Advance. Advance alone never applies suggested edits. Approval observes the final material after ordinary prerequisites. |
| V7 | Preview all source pins and archives without writes. Prove coverage by identity, preserved conversation and immutable original approvals. Refuse missing authority, unresolved effects and ambiguous conversion. Interrupt between documents and state switch, resume twice and compare bytes. Demonstrate current-only discovery, refusal of retired input and no runtime dependency on the converter. Check that v3 still enforces R2 ownership and non-vacuous PLAN. |
