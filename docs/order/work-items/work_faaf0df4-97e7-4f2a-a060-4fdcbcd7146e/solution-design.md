<!-- Order template: change-design-v2; authority: GW-DOC-LIFECYCLE-CONTEXT-V2, GW-DOC-TECHNICAL-ARCHITECTURE-V2 -->
# Solution design — Conversational Readiness and Markdown in chat

**Draft for review** · [Work request](work-request.md) · Order `release/v0.6.0` at `9a588496`

Readiness shows **one Markdown document, one conversation and one Accept findings action**. A new answer can change the document. Accepting it changes the affected upstream documents and starts a fresh review. The operator can continue asking questions at any point when the reviewer is available, including after a review with zero findings.

## Requirement-to-solution map

| Operator need | Design decision | Proof |
|---|---|---|
| Read formatted Markdown throughout chat | Use the existing Markdown renderer for every conversational body and document preview | V1 |
| See the full current assessment | Render the complete findings section from the selected revision | V2 |
| Refine findings by talking to the reviewer | Each completed assessment replaces the whole previous revision | V3 |
| Incorporate all agreed changes once | Bind one acceptance to the displayed revision and its exact document changes | V4–V5 |
| Continue in Readiness | Reassess independently after publication. Keep Advance separate | V6 |

## Canonical owner/affected boundaries

This is a proposed change to the existing owners. It confers no execution authority. Resolve the following through `pontivus-order.toml` before implementation.

- **Interaction** — GW-DOC-WORKBENCH-UX §§5.6, 9 and 14.6, GW-FR-221-READINESS-REVIEW-HIERARCHY and GW-FR-242-DIALOGUE-REPLY-CONTEXT own attention, findings and dialogue. GW-DOC-WORKBENCH-COMPONENT-ARCHITECTURE and GW-DOC-WORKBENCH-THEME own composition and typography. GW-DOC-MARKDOWN-WORKBENCH owns exact source and safe preview.
- **Authority** — GW-DOC-WORK-LIFECYCLE and GW-DOC-LIFECYCLE-CONTEXT own human progression and the boundary between a proposed edit and a new upstream decision. GW-DOC-TECHNICAL-ARCHITECTURE owns dependency direction.
- **Required contract change** — GW-DOC-CANONICAL-CONTRACTS §§10–11.2 currently require a finding-specific request, one target, a proposal-specific justification and a single-document receipt. Amend those owners and the corresponding lifecycle and Workbench rules together for the new R3 proposal form. Ordinary chat may produce reviewable suggestions. Only the explicit acceptance authorizes publication. Existing contracts remain binding until amended.

## Existing capability/reuse, behavior to replace, and necessary new concepts

| Observation at the baseline | Correction |
|---|---|
| `ActivityWorkspace.tsx` renders questions and final replies through Markdown, user replies as text and working drafts through `pre`. | Move message-body rendering to the existing dialogue primitive. Replace the draft's code container with the same Markdown presentation. |
| `ReadinessWorkspace.tsx` scans selected headings. The observed six findings were under “Readiness verdict” while “Adversarial findings” contained dependency tables. Repair content is displayed through `pre`. | Give the findings prose a stable location in the R3 draft. Render its complete body and readable document previews. |
| A pending ordinary R3 draft can prevent a repair request. The current button sends fixed text instead of the operator's instructions. | Let the existing conversation revise one R3 draft containing the findings and exact proposed edits together. Remove the separate request, justification and reject controls for this form. |
| `submitReadinessRepair` retires the producing Run after one document. | Settle all members of one accepted revision before retiring that Run. Reuse the admitted independent start. |

The only new relationship is between one review revision and its proposed document edits. Findings have no individual records, status, severity or independent lifecycle.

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
4. Under a new schema pin, reserve a single second-level **Findings** heading in the R3 template and `stage-prompt.ts`. Keep verdict, evidence, traceability and concurrency material in their own sections. Use the existing Markdown block parser to select through the next heading of equal or higher level, ignoring headings inside code fences. Render the slice without splitting it into cards or extracting instructions from its words. Never infer zero from unrecognized, missing or unreadable content.

## Contracts/state/data-flow changes

### Chat → current revision

Keep `ActivityComposer` and the existing Run input endpoint. Send ordinary conversation with a null request reference and answers with the exact required question reference. `stage-feedback.ts` supplies the conversation to the reviewer. The prompt requires a complete replacement R3 proposal whenever the assessment changes, including an explicit empty result. A clarifying question or an explanation alone keeps the previous revision. An answer can later add findings even after zero.

Require `edits` on each complete R3 assessment proposal in `src/core/contracts.ts`. An empty set means no applicable corrections. Only an explicit assessment can establish zero findings. Each edit binds one existing upstream role, current ArtifactRef, repository path, base digest and complete proposed UTF-8 text. Reuse the current proposal tuple and byte validators. One document may address several findings. One finding may affect several documents. Keep prose in the Markdown and exact write authority in the edits. When clarification is needed, use the existing question turn and keep the last assessment visible without enabling acceptance.

The daemon admits one coherent response against the provider turn's exact context. Use the existing proposal identity and supersession chain. Core selects the latest applicable revision from that Run. The browser displays the findings and previews from that same revision. A new turn, unresolved question, unsent instructions, changed base or missing observations prevents accepting an outdated view. Preserve the draft and show the reason. No parsing of chat text into consent.

### Accept findings → documents

Replace the readiness-repair command payload with one strict set format, including for a single target. Bind the WorkItem, Run, expected event and decision sequences, source hash, selected proposal id and digest of the reviewed content and ordered edits. The daemon reconstructs them from the immutable proposal. Record the explicit action against that revision as consent. Preserve the actual conversation as evidence without inventing a human justification.

Core checks complete membership, unique paths, correct owners, changed bytes and current bases. Allow Research, Requirements, Solution design and Implementation plan in dependency order. Resolve paths from the WorkItem. Recompute affected dependencies against the proposed combined result before writing. If a dependent document needs another correction, obtain a revised set first. Source intent, project manifest, general repository files and decisions outside the admitted authority retain their existing owning actions.

In `stage-settlement.ts` revalidate under the existing WorkItem and repository guards. Hold exclusion for every affected path in stable path order. Check the complete set before the first effect. Persist consent and one set-scoped adoption intent in one SQLite transaction. Bind each member's base, mode and postimage digest to the original proposal. Identify each member by proposal id and role. In `proposal-publication.ts` use the existing shell writer and staging custody per member. Keep the original intent open until every postimage is proved. File writes are sequential and may be partially visible on disk.

After readback, revalidate the combined material. In one settlement transaction record the set disposition, new ArtifactRefs, dependency edges, per-document evidence and conformance with one set receipt identifying every repaired owner. Extend the existing receipt lookup to select the exact member by owner. Retire the original Run once. Preserve the assessment as history without publishing it as a successful R3 Advance. No second writer, mutable finding store or new lifecycle state.

### Settlement → reassessment → continued chat

The daemon uses the existing independent R3 start with the exact retired predecessor after settlement. Use the receipt and successor Run linkage to resume a missed start after interruption and prevent two starts on reload or retry. Start from newly resolved material, without inheriting the previous provider session or treating previous conclusions as evidence of correctness. Keep earlier dialogue and the accepted revision readable in history. Route subsequent chat to the new current Run. Never submit an old unsent draft to it automatically.

`WorkItemWorkspace.tsx` follows the new attempt through the existing observation queries. `ReadinessWorkspace.tsx` shows application and review progress separately. An empty assessment leaves R3 interactive. `ActivityWorkspace.tsx` submits a phase decision only on explicit workflow action. Advance publishes the current R3 assessment through the ordinary path and never applies pending edits implicitly. Preserve existing Return, Save, Git and sign-off ownership.

## Decisions/rationale/rejected alternatives

- One Markdown section keeps the authoritative wording and reading order. Per-finding widgets would duplicate the document and introduce identity problems when chat merges or removes findings.
- A reviewed proposal carries exact changes. Asking the provider to invent edits after acceptance would authorize unseen content. Repeating the single-target command would retire the Run after the first write.
- The daemon owns reassessment because browser refresh or disconnection must not lose or duplicate the next attempt. Prior messages stay inspectable without preloading a fresh reviewer with a preferred conclusion.

## Compatibility/preservation

Apply GW-DOC-TECHNICAL-ARCHITECTURE §7 before activating the new R3 format. The standalone converter inventories affected WorkItems, previews changes and recovers finding descriptions even when recorded under the verdict. Preserve supporting tables, dialogue, drafts, approval evidence and exact original bytes. Stop on ambiguous material or unsettled publication and identify the required resolution. Validate converted documents before adoption. A retry must recognize completed conversions without replaying any repair. Update the provider schema, prompt, format repair, event validation and readback together.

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
| V2 | With the converter absent, refuse the old layout without mutation. Convert separately and reopen in the current application. All six descriptions appear once, supporting tables remain accessible and a fenced heading cannot cut the section short. Repeating conversion changes nothing. |
| V3 | Start with five findings. Chat adds one, then consolidates or removes two. See six then four with no stale entries. A required question keeps its precise answer binding. An obsolete revision cannot be applied. |
| V4 | One acceptance updates all and only the previewed documents, including a shared target and a cross-document change. Verify exact bytes, mode, receipt membership and refreshed dependencies. No phase change, Git commit or sign-off. |
| V5 | Interrupt after the first file, restart and repeat the original request. Prove one settlement and one successor. Repeat with foreign bytes, missing observations and a lost response. No overwrite, duplicate publication or invented completion. |
| V6 | Reassessment yields zero. Ask another question and obtain two findings. Accept and reassess again. R3 stays open until explicit Advance. Confirm Approval observes the final reviewed material after its ordinary prerequisites. |
