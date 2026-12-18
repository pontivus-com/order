# Complete lifecycle state-machine and human-control investigation

Investigation baseline: `release/v0.6.0` at `ade9e1960e7824a0110de516e7fc065263360954`. The installed `SOURCE_COMMIT` matches that revision. This report records evidence and proposed corrections, not implementation authorization, a replacement lifecycle specification or UAT acceptance.

## Judgment

The implementation is a hybrid automated authoring workflow, not the operator's requested human-directed workflow. The reported consent bypass is one symptom. Provider verdicts, conformance results, document freshness and recovery entitlements also determine phase movement or prevent the human from directing it. Adding one missing ACCEPT check would leave that broader mismatch intact.

The review covers the ten WorkItem stages, all sixteen `WorkItemTransitionCause` variants and their production mutation paths, six Run statuses, the four STAGE interaction projections, five execution-task states and the QA settlement boundary. It is a static transition/interaction review plus the specific installed event witness below, not execution of every path or certification of the delivery algorithms.

The requirement is not new: Git attributes the current human-led authoring/progression paragraph in `GW-DOC-LIFECYCLE-CONTEXT` §5 to `49eb8bd8f` on December 8. The current `GW-DOC-WORK-LIFECYCLE` introduction was updated at `6bdf9078d` on December 10. Nevertheless, both retain a machine-conformance gate, and other owners still prescribe automatic routing. Requirements alignment and implementation enforcement both failed.

The operator's current direction makes explicit final package approval the automation boundary. Before that boundary, the human owns authoring and phase decisions; assistance and assessments do not acquire that authority. Corrections must be consolidated at the existing canonical owners. This report does not turn those proposed changes into a second lifecycle contract.

Applicable owners resolve through root `pontivus-order.toml [refs]`: `GW-DOC-WORK-LIFECYCLE`, `GW-DOC-LIFECYCLE-CONTEXT`, `GW-DOC-CANONICAL-CONTRACTS`, `GW-DOC-WORK-ITEM-DOCUMENT-SYSTEM`, and `GW-DOC-MARKDOWN-WORKBENCH`. Their current consequences and discrepancies are identified below rather than copied into a second specification.

## Observed sequence

Read-only evidence: `/home/vagrant/.local/state/pontivus-order/order.sqlite3`, canonical WorkItem source and immutable Run bindings. WorkItem `work_d2f9780c-1306-4522-a986-8bb84f719912`, Project `pontivus-awb`, title `test`, is currently `R2/BLOCKED`. Times below are UTC on December 16.

| Time | Persisted fact | Meaning |
|---|---|---|
| 09:04–09:05 | R1 attempt 6 explicitly linked to the December 14 ACCEPT `event_bfd02832-73bc-4ce6-b527-48110bae26b3`, then completed and entered R2. | This earlier recovery has recorded consent. It must be distinguished from the later unauthorized progression. |
| 09:45:27 | `event_87965300-c3bf-47ec-a31f-eda498277fe5` recorded R2 → R1 with cause `AUTHORITY_CHANGED`; retained observations identify R1 as stale. | There was a fresh stage entry. This evidence does not identify whether its initiating reconciliation was a user click; no inference of an unsolicited reconciliation is made. |
| 09:45:30 | R1 attempt 7, `run_f77fb354-18d0-4ce6-8142-0add30553be0`, started on that new entry. Its Start has no `acceptedDecisionEventId`. | Earlier acceptance cannot supply consent for this new entry. This Run contains no `STAGE_DECISION_RECORDED` or proposed outcome. |
| 09:46:52 | `event_56e7d1fc-7c86-4e73-b31d-d89cdd3ac7b5` completed R1 using existing artifact `artifact_8079236c-07d7-4c59-acf2-d974b0559f9b`; conformance passed and `event_74086e3f-e109-42f2-86bf-a5b462a98003` entered R2. | A valid retained artifact substituted for missing current human consent. This is the concrete unauthorized advancement. |
| 09:46:54 | R2 attempt 2, `run_902bd2f2-ad83-45b7-82d0-b3dc022bda74`, started internally. | The scheduler consumed the entry created by that unauthorized completion. |
| 09:48:15–09:48:53 | R2 asked `event_8ac6b82b-003d-4148-badb-2510e047ddf9`; the human answered in `event_cb8bd6c6-584a-43f8-a0d8-be94abcac4a0` that the purpose was testing Order's workflow. | The human supplied a direction; there was no R2 acceptance or closure command. |
| 09:49:47 | Provider event `event_b8b8e02f-a9ab-4f11-b6f3-739efacd5ba9` declared `STAGE_BLOCKED`, with the quoted reasoning about missing intent and authority. | The daemon terminalized the Run and changed the WorkItem to BLOCKED on the strength of the provider's declaration. |

The source already says “test item only, no research, investigation etc. needed”; its SHA remains `sha256:37774953c5ba387ffb6c1d74d7c627e22aa553c13d9083a57bb019861f36a6a4`. The new R1 and R2 bindings both select `opencode-go/hy4-flash`. The latest failure is therefore distinct from the earlier free-model quota and retained-binding defect.

## Complete transition inventory

The stage set is `IDEA`, `R1`, `R2`, `DESIGN`, `PLAN`, `R3`, `AWAITING_SIGNOFF`, `EXECUTION`, `AWAITING_ACCEPTANCE`, `COMPLETE`. `src/core/lifecycle.ts` owns the aggregate transition algebra; the table includes all sixteen cause variants, including downstream automation that should be retained.

| Cause | Current controlling producer and effect | Disposition against the operator's direction |
|---|---|---|
| `START_RESEARCH` | Explicit Start → R1, in `stage.ts`. | Retain the human direction. Starting assistance within that chosen phase does not authorize later advancement. |
| `STAGE_COMPLETED` | Provider completion → fixed next stage, R1 terminal outcome, or R3 return destination; `stage-settlement.ts`. | Replace provider/conformance authority with the explicit human phase decision. Existing accepted consent must remain protected while the productive protocol is corrected. |
| `SOURCE_AUTHORITY_CHANGED` | Source Save/reconciliation → R1 except at IDEA/COMPLETE; `work-item-source.ts`, `source-observation.ts`, `stage-save.ts`. | Separate stale-material/approval invalidation from phase selection. A content write or observation must not independently choose and launch Research. |
| `LIFECYCLE_ARTIFACT_CHANGED` | Artifact Save/adoption → artifact owner; `artifact-commands.ts`, `proposal-publication.ts`, `stage-save.ts`. | Preserve exact writes/invalidation; phase change requires the human's explicit direction. |
| `STAGE_RETURN` | Human Return → earlier reached phase; `stage-settlement.ts`. | Retain a direct human return, subject to identity/effect safety. Remove dependence on model verdicts or a pending conformance obligation as the substantive decision owner. |
| `CONFORMANCE_RETURN` | Settlement chooses earlier defective/stale owner; `stage-settlement.ts`. | Findings may recommend a return; the human chooses the phase. Do not turn the finding into an automatic authoring transition. |
| `BLOCK_CURRENT_OWNER` | Provider block/preparation hold before sign-off; task aggregate block during implementation; `stage.ts`, `execution-settlement.ts`. | Remove the model's semantic authority over human authoring. Preserve truthful operational failures and signed delivery holds without conflating them with phase choice. |
| `RESUME_CURRENT_OWNER` | Explicit Resume with revalidation; `stage.ts`, `execution-actions.ts`. | Restore the requested operation without advancing a human phase or reinterpreting the product decision. Keep post-signoff task recovery. |
| `SIGN_OFF` | Exact human package approval creates execution tasks; `approval-authority.ts`, `coordinator.ts`. | Retain as the explicit start of automated delivery, with package identity and executable-input integrity. Remove a model's substantive veto over the human's readiness decision. |
| `RECONCILE_AUTHORITY` | Human reconciliation command, but computed stale owner fixes destination; `stage-currentness.ts`, `authority-reconciliation.ts`. | Expose impact and let the human direct authoring. Preserve stale-approval refusal for execution; detecting drift is not a phase decision. |
| `EXECUTION_RETURN` | Classified signed-work failure or exceptional human QA reanalysis → upstream; `execution-settlement.ts`, `qa-settlement.ts`. | Preserve stopping delivery beyond its signed authority. Hand control back to the human; do not automatically begin upstream authoring. |
| `EXECUTION_COMPLETED` | All signed tasks succeed → QA, or independently established all-no-op completion; `execution-settlement.ts`. | Retain automated delivery settlement and exact package evidence. No routine human acceptance step is added. |
| `QA_REVIEW_STARTED` | Coordinator starts the entitled QA correction/review round; `execution.ts`. | Retain automatic execution/QA cycling within the approved scope. |
| `CANDIDATE_VERIFIED` | Exact independent QA proof → COMPLETE; `qa-settlement.ts`. | Retain automated completion. |
| `QA_VERIFICATION_HELD` | QA cannot establish its exact proof/prerequisite → held QA; `qa-settlement.ts`. | Retain an actionable delivery hold with successful facts intact. |
| `QA_VERIFICATION_RESUMED` | Resolved exact QA hold → active settlement; `qa-settlement.ts`. | Retain recovery into automatic QA, not another manual acceptance workflow. |

The scan also included the SQLite lifecycle writers and source-projection updates: source reconciliation can write the routed phase through `updateWorkItemSourceProjection`, not only `updateWorkItemLifecycle`. The standalone `setWorkItemStatus` and `promoteIdeaToR1` helpers have no production callers in this baseline; they are not asserted to be live bypasses.

### Run, interaction and command consequences

| Reviewed area | Current behavior and correction implication |
|---|---|
| Run status: RUNNING, WAITING_FOR_INPUT, COMPLETED, BLOCKED, FAILED, CANCELLED | These describe an AI/effect attempt. They must not independently choose the human's authoring phase. `stage.ts` currently turns provider BLOCKED into aggregate BLOCKED; terminal dialogue also prevents ordinary human reply. Keep actual failure/cancellation/effect-custody facts. |
| STAGE interaction: PROCESSING, OPEN, REQUIRED_INPUT, CLOSED | `stageRunInputRefusal` fences input during accepted conformance and requires the exact model request when one exists. Correlation and concurrent-effect protection are useful; a question/category or conformance verdict must not acquire product/phase authority. |
| Approval, revision and Return | `currentProposedStageDecision`, the HTTP decision command and `ActivityWorkspace.tsx` depend on a model-proposed outcome. A human cannot direct forward progress without that proposal; accepted conformance also fences Return, Cancel and further input. Replace that substantive dependency with direct human command admission. |
| Direct authoring and R3 | Source/R1/R2/DESIGN/PLAN are editable, but R3 is explicitly read-only under `GW-DOC-MARKDOWN-WORKBENCH` §6.2 and `artifactDirectEditIsAllowed`. Readiness is treated as an independent machine verdict that must be rerun. Resolve this mismatch with human-owned pre-implementation authoring/approval; retain previous independent assessments as immutable evidence, not a veto. |
| Source edits, artifact edits and governance adoption | These preserve bytes and invalidate downstream material, but also route phases and can start new Runs. Publication consent is not automatically consent to a new authoring phase. Current revision/Save consequences require corresponding canonical-owner alignment, not only UI relabeling. |
| Retry, Continue, Resume and restart | `recoverStageContinuation`, `wakePendingStageEntry` and `runCoordinatorTick` recover entries/accepted obligations automatically; `scheduleStageTurn` wakes successors after turns finish. Preserve recovery of an exact human-requested operation and physical drainage, but prohibit inference of a new phase decision. Explicit Retry is an attempt decision, not blanket authority for the phase chain. |
| Cancel and archive | Cancel terminalizes an attempt and rejects its pending unaccepted draft; archive is an explicit separate human command. Cancel/Return can be refused while conformance/hold custody owns the interaction. Preserve safe cancellation and publication reconciliation; retire semantic model/conformance custody that prevents the human from directing the work. Archive must not be inferred from model assessment. |
| Signed task/QA state | TODO, RUNNING, CANDIDATE_DONE, ALREADY_SATISFIED and BLOCKED feed dependency scheduling and aggregate completion. `candidate-verification.ts`, execution and QA settlement retain exact membership, evidence and correction entitlement. Their automation belongs after approval; this review found a boundary problem where upstream returns feed the same generic authoring wake. No full correctness claim for every delivery algorithm is made. |

## Findings and required correction scope

### 1. P0 — human acceptance is conditional rather than mandatory in completion admission

`src/core/stage-admission.ts:stageProviderBatchRejectionCode` constrains an accepted conformance turn to terminal controls, but does not reject completion on an ordinary authoring turn. `src/daemon/stage-settlement.ts:persistStageCompletionBatch` checks accepted outcome/artifact identity only inside a branch conditional on an existing `acceptedDecisionEventId`; absence skips the check. Its durable-input coverage helper answers a different question and returns true when no durable decision request exists.

After structural/currentness checks pass, settlement calls `transitionWorkItem`, records conformance and the next entry. `src/daemon/stage.ts:scheduleStageTurn` then wakes that entry. Existing artifact validity is consequently sufficient to reach this path without consent. The shared code applies to R1, R2, DESIGN, PLAN and R3, including R3 return outcomes; runtime proof here is R1 → R2, not a claim that every stage was exercised.

This contradicts `GW-DOC-LIFECYCLE-CONTEXT` §7 / GW-FR-097 and `GW-DOC-CANONICAL-CONTRACTS` §§10–11.1. A mandatory consent check closes this existing-contract hole, but is insufficient as the overall remedy: the revised protocol should make the human command itself own phase movement, instead of depending on a subsequent model conformance completion. Preserve earlier decisions as evidence without allowing them to authorize a new entry.

### 2. P0 — a model assessment can become a lifecycle block and close human dialogue

`src/daemon/stage.ts:persistAndReactStageBatch` consumes `STAGE_BLOCKED` by invoking `BLOCK_CURRENT_OWNER` and terminalizing the Run. The provider batch validator checks owner/shape, not whether an independently established operational prerequisite actually failed. `submitRunInputUnlocked` subsequently requires an ACTIVE WorkItem and an open interaction, preventing the human from simply continuing the blocked dialogue.

The R2 explanation therefore became controlling state. The current contracts expressly permit provider-originated blocks, so this is partly an authority/design correction, not merely a missed validator. Resolve that boundary in `GW-DOC-LIFECYCLE-CONTEXT` and `GW-DOC-CANONICAL-CONTRACTS`: semantic disagreement, incomplete drafting and recommendations belong in the human conversation; actual infrastructure, integrity and unavailable-execution prerequisites need distinct actionable treatment. A model's opinion must not acquire the authority to stop, return or advance the human-owned authoring workflow.

### 3. P1 — the model also controls whether the human receives a forward action

`ui/src/ActivityWorkspace.tsx` obtains `currentProposedStageDecision` from model-authored outcome/material and renders “Accept and continue” only when that proposal exists. `submitStageDecisionUnlocked` likewise requires that proposed outcome. The label already expresses forward consent; this report does not prescribe a redundant second click after an explicit “Accept and continue.” The defect is that the provider can bypass consent, while also withholding the material needed to offer it.

Align the command, domain and UI owners so human approval, revision and reached-stage return are explicit decisions across all five pre-signoff stages and the final approval boundary. Remove the mandatory productive model conformance hop as the source of phase authority. R3's current read-only independent-verdict rule also needs alignment at its owner, not an editor bypass. Keep exact material/version/identity checks; distinguish inability to form a valid execution package from the model refusing the human's product judgment.

### 4. P1 — clarification durability and authoring completeness create a circular interaction

`GW-DOC-WORK-ITEM-DOCUMENT-SYSTEM` permits LOCAL requirements without permanent P3 owners, so an empty P3 map alone does not establish a blocker. It also requires durable intent adoption and a non-empty v2 requirement ledger. The reported WorkItem intentionally requests a workflow exercise with no product implementation. R2 should expose that mismatch for a human disposition rather than invent work or declare that the human must provide different intent.

The current clarification route sends the human to source Save, which returns progressed work to R1 and internally starts that owner (`src/daemon/coordinator.ts:wakeAfterStageTransition`, source/Save owners). Artifact Save and governance adoption likewise compute an owner. `persistStageCompletionBatch` can return work on a conformance finding, and reconciliation fixes the destination from a computed stale owner. These are policy-driven phase choices, not just missing buttons. Separate material validity from selected phase at their existing owners. Changed intent must still invalidate stale approval; preservation of integrity does not authorize another substantive phase decision. No silent chat-to-source write or fabricated requirements/tasks is proposed.

### 5. P1 — prompts and managed methodology send mixed instructions

`src/shell/opencode-turn.ts:503` says completion requires exact human ACCEPT. In contrast, `src/daemon/stage-prompt.ts:93–101` tells the model that an adopted current artifact and conformance permit completion without restating that entitlement condition. The validator fails to enforce the stronger rule. The active R2 method also includes `moka/grill-me`, whose retained text instructs the assistant not to accept bulk agreement and to demand a further answer. That is a potential contributor to excessive interviewing, not proof that this sentence caused the observed block.

Align generated context and managed methodology with their canonical owner after the decision boundary is settled. Methodology must not veto an explicit human disposition. Historical Run prompts/bindings remain immutable; correction belongs in future admissions and the canonical packaged/current method owners.

### 6. P1 — prior verification did not prove the critical refusal boundary

The existing `LC-B03 conformance settles only the exact accepted output` case has a `no-accept` variant, but supplies a nonexistent artifact id on a fresh fixture. Missing-artifact refusal can satisfy its no-promotion assertion without proving rejection of absent human consent when a valid artifact already exists. The observed re-entry case supplies exactly that valid retained artifact. Previous broad readiness conclusions overstated what the passing evidence established.

No test was created, changed or executed in this investigation. Future explicitly authorized boundary coverage should isolate: valid existing output without current consent; consent from an earlier entry; the matching current human action; provider-originated semantic block versus continued human interaction; explicit Return; and no execution before final sign-off. Expected results must come from the resolved human decision contract, not copied transition implementation. Exact test names and mutation permission remain with the operator and existing case-allocation owner.

## Correction sequence

1. Consolidate the operator's direction at `GW-DOC-WORK-LIFECYCLE` and `GW-DOC-LIFECYCLE-CONTEXT`. Replace the hybrid model-conformance progression rule; align P6, Markdown/R3, source-edit and Workbench obligations by identifier. Keep explicit final approval as the automation boundary.
2. Make the existing human phase command the decision owner. The human approves/advances, requests revision, returns, or stops work. The AI supplies requested assistance/findings/drafts; its completion, question, verdict or semantic objection cannot commit a phase/status decision. Ordinary editing and freshness observations invalidate material without independently moving the human's selected phase.
3. Simplify existing pre-approval orchestration accordingly: remove phase authority from provider terminal controls, required model outcome proposals, mandatory linked conformance Runs and automatic routing/wake consequences. Do not replace them with another generic workflow abstraction. Retain exact human receipts, atomic writes, identity/hash checks, effect drainage, real operational errors and immutable history. Existing accepted obligations require a history-preserving transition to the corrected protocol rather than blind replay or deletion.
4. Preserve signed implementation/QA scheduling, correction loops and automatic verified completion. At a genuine need for upstream authoring, stop out-of-scope delivery and return control to the human. `blockOldApprovalAndReturn` and QA/source return producers currently record entries that the shared coordinator can wake as STAGE work; correct that handoff as part of the boundary change. A new package still requires explicit approval before delivery resumes.
5. Apply only separately authorized, named behavioral checks to actual public domain/daemon boundaries, including each human phase, absence of movement from AI/freshness/restart alone, continued interaction after a semantic objection, exact approval start and automatic QA settlement. Reuse unaffected evidence; no full suite or live WorkItem manipulation as a substitute.
6. Review the exact installed correction before resuming this WorkItem. Do not rewrite or erase the unauthorized transition or prior human decisions; reconciliation must preserve them as historical facts.

The existing final sign-off owner (`src/daemon/approval-authority.ts:signOffWorkItemUnlocked`) is already a separate explicit package-hash command. Its approval commit and `coordinator.ts:signOffWorkItem` productive refill provide the automation handoff to preserve. The upstream-return boundary needs correction; this does not justify rewriting the internal delivery algorithms. No installation, state mutation, production fix, campaign-gate change or UAT PASS occurred during this investigation.
