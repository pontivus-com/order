<!-- Order template: change-plan-v2; authority: GW-DOC-LIFECYCLE-CONTEXT-V2, GW-DOC-CANONICAL-CONTRACTS-V2, GW-DOC-SPECIFICATION-STANDARD-V2, GW-DOC-LIFECYCLE-CONTEXT, GW-DOC-CANONICAL-CONTRACTS, GW-DOC-SPECIFICATION-STANDARD, GW-DOC-TECHNICAL-ARCHITECTURE, GW-DOC-WORK-ITEM-DOCUMENT-SYSTEM, GW-DOC-WORKBENCH-UX, GW-DOC-MARKDOWN-WORKBENCH, GW-DOC-WORKBENCH-COMPONENT-ARCHITECTURE, GW-DOC-MINIMUM-CHANGE, GW-DOC-VALIDATION-STANDARD, GW-DOC-AGENT-OPERATING-RULES -->
# Order 0.6.0 implementation plan — restore the Workbench over SQLite

**Current plan · 2 January 2027 · implementation and acceptance outstanding**

This replaces the [superseded implementation plan](implementation-plan.md) in full. Continue from the implemented SQLite backend. Restore the operator experience that preceded the migration. Every retained difference in a productive screen must be necessary to use the current lifecycle contract or remove an obsolete file operation.

| Reference | Use |
|---|---|
| `a6b14b318834246c1c929d6a320be15b51866c77` | Compare the original screens, document content, actions, feedback, keyboard behavior and navigation. Read the original files with `git show` in the existing checkout. |
| `7bee39ec171306ccd6571a1f8315a028ff0c65cb` | Isolate the migration's UI changes. All 23 paths below changed in this commit. |
| `7298e5de719d963ec6d67cdc7f45150d4c888ccf` | Inspected implementation on `release/v0.6.0`. Check later changes before editing. Preserve unrelated work, installation state, offline migration and recovery. |

Use the [request](work-request.md), [requirements](requirements.md), [design](solution-design.md) and [difference ledger](solution-design/architecture-differences.md) for traceability. Resolve the cited owners through `pontivus-order.toml`. This planning document does not alter those owners, authorize a live data rewrite or transfer an earlier approval.

## Acceptance target

An operator opens one complete document, reads or edits it in the familiar Workbench, reviews meaningful changes and explicitly saves or decides. The same document remains intelligible in proposals, Readiness, Approval and history. Order manages identities, relationships, revision selection and validation behind the scenes. Human judgment about intent, requirements, scope, corrections and approval remains explicit.

Keep existing screens, layout, navigation, dialogue, editor, shortcuts and actions. The allowable differences are removal of retired lifecycle file operations, the minimum input needed for valid intake, and accurate feedback or consent where the current operation requires it. Keep project Git, manifest registration, candidate operations and historical inspection. Exclude redesign, unrelated pre-existing UI issues, new workflow stages, a second document store and a return to repository WorkItem files.

## Implementation sequence

### W1 — Resolve the document editing contract

**First.** R01, R04, R08–R10, R18, R26–R31, R35 · SD01–SD04, SD06, SD11 · D02, D04, D08 · C01, C06, C18.

The original editor accepted one Markdown body. The new contract permits a required outcome plus optional narrative, and permits Requirements and Plan with no narrative. Hiding the selector or joining strings on display would leave information missing or edits ambiguous.

Reconcile R18, R35 and the structured-control passages of SD11 and the [difference ledger](solution-design/architecture-differences.md) with `GW-DOC-WORKBENCH-UX` §§11.4A, 14, `GW-DOC-MARKDOWN-WORKBENCH` §§5–7, 17, `GW-DOC-WORKBENCH-COMPONENT-ARCHITECTURE` §§8.12–8.12.1 and `GW-DOC-CANONICAL-CONTRACTS` §31. Resolve any required semantic change at its existing owner before implementing the affected write. Keep unrelated decisions intact.

Define the exact correspondence between what the operator reads, what an edit changes and which existing typed facts must survive. Cover each case below in the owning contract. Do not infer machine authority from arbitrary Markdown headings, labels, text similarity or array position.

| Material | Required result |
|---|---|
| Change and Defect | Show the full request once. Cover outcome alone, distinct supporting narrative and imported narrative containing the outcome. An outcome edit must reach subsequent prompts and assessment consistently. Preserve unrelated text byte for byte. |
| Investigation and Audit | Preserve the complete request and respective terminal paths without adding a delivery outcome or plan. |
| Research and Design | Preserve exact Markdown and existing references across unrelated edits. |
| Requirements | Present every statement even with absent narrative. Preserve stable identity, disposition and owner during prose edits. A deliberate change of authority must remain possible and reviewable through the governed interaction. |
| Plan | Present every task, objective, scope, exclusion, dependency, forecast, authority, concern, gate, criterion, proof target and coverage decision, including document-only reasons. Preserve unchanged relationships through edits and reordering. |
| Readiness, signed and historical material | Present the exact selected evidence and decision context read-only. Never reconstruct a historical document from current heads. |

**Completion evidence.** For each shape, show an unchanged round trip, a single intended edit and an ambiguous or invalid edit. The first preserves all facts, the second changes only the intended facts, and the third retains the draft with actionable feedback and leaves the selected revision unchanged. If an edit cannot be mapped unambiguously, resolve that specific contract gap here. Never silently discard content, manufacture a decision or invoke a model on Save.

### W2 — Keep interpretation and persistence behind the Workbench

**After W1.** R01–R10, R19–R22, R27–R31, R34–R37 · SD01–SD07, SD10–SD11 · D01–D04, D08 · C01, C06, C10, C18.

Trace the existing owners before changing them. Start with `src/core/lifecycle-content.ts` and `src/core/work-item-source.ts` for pure content rules, `src/daemon/work-item-source.ts` and `src/daemon/artifact-commands.ts` for commands, and `src/daemon/server.ts` for transport. Check `src/daemon/stage-prompt.ts` and `src/core/execution.ts` as downstream consumers. Reuse the existing SQLite revision and selection transaction. Change only the owners needed for W1.

Keep one authoritative typed revision. Reuse the existing read and Save paths. Retain expected revision, selected dependencies, active-Run exclusion, proposal consent, conflict handling and exact readback. Keep eligibility, interpretation and validation out of React. Avoid a parallel parser, compatibility API, browser policy, cached Markdown authority or new storage format.

**Completion evidence.** Compare the selected revision, reopened document and downstream input after Save. Prove a stale competing Save preserves the losing draft, a failed response does not duplicate a mutation, and a change cannot silently update approved history. Check semantic ownership and dependency direction before connecting the editor.

### W3 — Restore the existing screens

**After W2.** R02, R05–R07, R11–R22, R24, R26, R31–R37 · SD07–SD12 · D05–D09 · C01, C06, C09–C10, C18.

Use the following as a disposition of the entire `ui/src/` delta. Reapply the original interaction at the affected passages. Do not check out old files wholesale. Keep current integration wherever it already meets the target. The inventory is an audit boundary, not a requirement to edit every file.

| Restore presentation in these nine files | Minimum retained adaptation |
|---|---|
| `DocumentWorkspace.tsx` | Restore one complete document, currentness and read-only status, relevant context, Save consequences and feedback. Remove field selection, schema forms, duplicate Saved revision and partial document reconstruction. |
| `CreateWorkItem.tsx` | Restore the original dialogue and established controls. Collect only content required to create a valid request. Remove raw feature-local form controls and obsolete location display. |
| `MarkdownEditor.tsx` | Preserve CodeMirror, Edit/Preview/Split, formatting, keyboard use, Save/Cancel, dirty buffer, conflict and retry. Bind confirmation to the exact draft being discarded. The migration removed the custody-pending Save path and hard-coded `custodyPending: false`. Retain the submitted draft and its identity until revision readback resolves an uncertain Save. Keep the retired filesystem reconciliation path removed. |
| `ProposalReview.tsx` | Restore the complete marked-up proposal as the primary review surface. Bind it to the exact candidate and base. |
| `DocumentChangeView.tsx` | Compare human-readable document changes, including meaningful changes to relationships. Preserve separate project manifest comparison. Never send serialized lifecycle JSON to the Markdown diff. |
| `ReadinessWorkspace.tsx` | Restore one formatted Findings document, whole-set consent, conversation and composer. Show each proposed correction and meaningful diff before consent. Separate technical evidence from findings. |
| `ActivityWorkspace.tsx` | Show the complete draft in the established conversation and preserve pending, failed and settled feedback. |
| `run-event-presentation.ts` | Name the document and action in activity. Keep revision IDs out of ordinary subjects. |
| `WorkItemContext.tsx` | Retain the existing inspection destination. Replace obsolete file identity with exact revision identity where needed. |

| Preserve presentation in these seven files | Integration only |
|---|---|
| `WorkItemWorkspace.tsx` | Selection, title, freshness, authoring guards, Return and refresh against the correct revision. |
| `WorkItemQueue.tsx` | Durable queue, archive and restore without discovery. |
| `app.tsx` | Intake submission, selection and safe recovery after an uncertain response. |
| `SignoffReview.tsx` | Show the full reviewed SOURCE and package bound to the external Git baseline. |
| `ExecutionWorkspace.tsx` | Inspect immutable signed material and existing task evidence. |
| `AcceptanceWorkspace.tsx` | Preserve QA decisions, recovery and Return against current authority. |
| `workbench-presentation.ts` | Resolve semantic labels and currentness from admitted facts. |

| Retain integration or deletion in these seven files | Check |
|---|---|
| `http.ts`, `query-keys.ts`, `settings-queries.ts` | Keep revision-aware transport and cache identity. Leave discovery and lifecycle Git calls retired. |
| `useWorkItemCommands.ts`, `useWorkItemObservation.ts` | Keep guarded commands, exact readback, refusal continuity and asynchronous updates. |
| `documentation-git.tsx` | Keep deleted. |
| `RepositorySettings.tsx` | Keep lifecycle document relocation and filesystem reconciliation removed. Preserve unrelated settings and project Git controls. |

**Completion evidence.** Compare each affected interaction against the baseline. Reject Field/Narrative switching, Structured fields, direct disposition codes, raw property names, newline array editors, binding maintenance, duplicate document disclosures and serialized evidence in productive views. Preserve meaningful choices and technical inspection through the existing owners. Check documents with no narrative and changes affecting only structured facts. A blank editor or an apparently unchanged proposal in either case fails acceptance.

### W4 — Verify the integrated result independently

**After W3.** R01–R22, R24–R37 · SD09–SD13 · D08, D09, D11. Keep the existing R23 backup and offline migration behavior outside this correction.

Use `GW-DOC-AGENT-OPERATING-RULES` and `GW-DOC-VALIDATION-STANDARD` §6.1 for targeted proof. The following are proof allocations. This document grants no permission to change protected verification material. Resolve any required test change with its owner before candidate signature.

| Existing proof | Independent expected behavior |
|---|---|
| `tests/workflow-browser-journey.test.ts` · `WORKBENCH-STRUCTURED` | Replace dependence on the removed controls while preserving the assertion that a deliberate authority change creates a new revision, leaves the statement intact and preserves the old revision. Include a narrative-free Requirements document. |
| Same file · `WORKBENCH-REFRESH` and `WF-J03` | Failed or late polling preserves the selected item, document, draft and applicable refusal. Return preserves conversation and exact material. |
| `tests/sqlite-lifecycle.test.ts` | Verify all four kinds, exact revision history, restart, selection versus proposal, competing Saves and retained dependencies at the public boundary. |
| `tests/workflow-r3-repair-review.test.ts` | Verify complete findings, readable before/after material, guarded whole-set consent, independent reassessment and blocked sign-off when stale. |
| `tests/approval-signoff-result.test.ts` | Verify approved inputs, task identity and Git baseline remain reproducible after later edits. |
| `tests/workflow-browser-journey.test.ts` · `WF-J01` | Demonstrate readable SOURCE through Readiness, explicit Approval, signed execution, independent verification, QA and COMPLETE. Inspect the actual document and proposal content at each step. |

Use the two preserved AWB requests, **Kubernetes Dev update** and **K8s and Infra updates**, for read-only comparison against their originals. At inspection each had a 79-character outcome within a 47,558-character narrative. Verify the opening view, final line and absence of duplicated outcome text. Use isolated data for edits, cancellation, stale writes and restart. Keep private request content out of committed fixtures and reports.

The coordinator audits the combined diff against both pins, accounts for each remaining operator-visible difference and checks that retired consumers stay absent. An independent reviewer examines the actual screens, saved values and targeted results. Record exact commands and PASS, FAIL or UNVERIFIED for applicable checks. Report missing proof explicitly. Prior journey results cannot establish parity for this change.

## Canonical order-tasks block

This is the replacement engineering plan in the design WorkItem. The work units above carry no executable delegation.

```order-tasks
{"version":1,"tasks":[]}
```
