<!-- Order template: change-plan-v2; authority: GW-DOC-LIFECYCLE-CONTEXT-V2, GW-DOC-CANONICAL-CONTRACTS-V2, GW-DOC-SPECIFICATION-STANDARD-V2, GW-DOC-LIFECYCLE-CONTEXT, GW-DOC-CANONICAL-CONTRACTS, GW-DOC-SPECIFICATION-STANDARD, GW-DOC-TECHNICAL-ARCHITECTURE, GW-DOC-VALIDATION-STANDARD, GW-DOC-AGENT-OPERATING-RULES, GW-DOC-MINIMUM-CHANGE -->
# Conversational Readiness implementation plan

**Unsigned.** [Request](work-request.md) · [Research](research.md) · [Requirements](requirements.md) · [Design](solution-design.md) · [Readiness refactoring](#readiness-refactoring) against `bcc7fa70`

## Exact task units/dependencies/objectives

The remaining CR4–CR5 work is A1–A4 below. The five delivery steps and single **CR-DELIVERY** block describe the encompassing CR1–CR8 change. Do not repeat completed rollout work, run upstream stages or treat that unsigned block as authority to execute. The [addendum](solution-design-addendum.md#requirement-to-solution-map) identifies the gaps and expected behavior.

### Readiness refactoring

One integrated change. A1 and A2 supply the review inputs for A3. A4 verifies their combined behavior. The coordinator keeps one writer per path, including the shared prompt, and integrates the result. Apply the same review on entry, revision and reassessment. Keep the current interaction, proposal and receipt states.

**A1 · Review intent and prerequisites (G1, G3).** In `stage-prompt.ts` consolidate the repeated scope, coverage and timing instructions into the existing R3 assessment questions. Leave format and task grammar with their existing owners. Present the requested outcome and exclusions before the proposed work. Require the reviewer to compare R2's interpretation with the source before assessing task prerequisites. For each request for information, identify the missing fact or governing decision and why the document cannot be completed now. A draft that expands a clear request requires a correction.

First specify the consistency check at GW-DOC-CANONICAL-CONTRACTS §11.1 using §37.3. Pair clarification with conversational input and a separate non-execution decision with a durable decision. A task prerequisite may need evidence or a decision. In either case require the current task and delegated outcome. Apply this in `requireScopeEvidence` using `isDurableDecisionRequest` in `stage-admission.ts`. Keep current source and PLAN reads in `stage.ts`. A matching category cannot prove the question is necessary. Challenge its substance in the independent review. No new classifier, scope flag or retry prompt.

**A2 · Check completeness (G2).** In `governance.ts` extend the comparison behind `unregisteredRequirements` to compare selected declarations, current R2 owners and manifest bindings by exact key and source. Reuse `declaredRequirementKeys` and `projectRequirementOwners` from `work-item-source.ts`. Replace the unbound-only list in `stage-prompt.ts` with this single comparison for R2 and R3. Leave authority selection with its existing owner. The daemon reads the admitted bytes. Remove its duplicate filename filter and let core interpret the selected Markdown using the existing ledger and heading rules. With no R2 yet, supply declarations for drafting. A malformed ledger must surface as a defect.

The reviewer decides applicability. For an applicable omission correct R2 and downstream coverage. Request a binding only if missing. Preserve unrelated and private rows. Reuse `requireEligibleRegistration` for additions and `requireRequirementCoverage` for declared coverage. A collision requires resolution by its owner. Never register every candidate automatically.

**A3 · Check the correction (G4, after A1 and A2).** In `requireScopeEvidence` compare the cited base passage with the proposed replacement. Refuse a change confined to unrelated text that leaves the cited defect intact. Use the existing Markdown section boundaries for context. Do not compare absolute offsets across revisions or require every occurrence of a phrase to disappear. Moved, repeated or ambiguous text needs semantic review. Check insertions through the existing declaration, binding and section validators. A textual difference alone cannot establish resolution.

Use `validateReadinessEdits` for the complete proposed package at preview and consent. Recheck current bytes at consent. Keep one replacement per owner, including shared targets, and retain revalidation of unchanged dependents. In `stage.ts` use `stageRank` from `lifecycle.ts` instead of a local order array when adding revalidations. Keep the guarded publisher, retry, receipt and fresh R3 start unchanged. Evaluate unresolved meaning again from the settled documents. Do not add per-finding state, a second writer or a browser decision.

**A4 · Verify the integrated result (G5, after A3).** Use the [verification contract](#verification-contract) and [acceptance example](solution-design-addendum.md#awb-acceptance-example). Check strict types, format, lint and compiler-resolved dependency direction. Review the diff against each responsibility above. Remove any duplicate selector, parser or validation branch. Repeating one decision on fresh inputs at consent is required. No UI, storage, conversion, installer, sign-off or operational changes are planned.

| planTaskId | independent on Approval.baselineCommit | task-local refs/concern scope | ordering-only dependsOn + rationale | physical forecast + semantic owner/effect boundary | independent gateIds/validation + safe overlap |
|---|---|---|---|---|---|
| CR-DELIVERY | Yes, after the prerequisites below | See the single block below | None. One coherent format transition | Core admission, daemon publication, shell custody, Review and offline conversion | One candidate. Overlap only disjoint assignments within a step. |

In a signed Order Run one builder performs all five steps under GW-DOC-OPENCODE-INTEGRATION-V1 §6. The specialist assignments below apply only to separately authorized external collaboration under GW-DOC-AGENT-OPERATING-RULES.

## Requirement/design traceability

The Work request supplies P2 intent. The CR identifiers below refer to the P3 acceptance criteria in [Requirements](requirements.md#acceptance-criteria). Follow [Design](solution-design.md#canonical-owneraffected-boundaries) for P4 boundaries and P5 decisions, GW-DOC-CANONICAL-CONTRACTS for P6 and the single P7 block for execution scope. The design's V1–V7 are behavioral examples, distinct from the validation standard's phases.

| Step | P3 criteria and acceptance owners | Integration output | Design proof |
|---|---|---|---|
| 1 | CR6, CR7 · GW-FR-098-READINESS-AUTHORITY-TOPOLOGY-REVIEW, GW-FR-011-VERSIONED-AUTHORING-SCHEMAS | One current catalog, one section interpretation | V2, V7 |
| 2 | CR2–4 · GW-FR-221-READINESS-REVIEW-HIERARCHY, GW-FR-242-DIALOGUE-REPLY-CONTEXT, GW-FR-207-PROPOSAL-AUTHORITY-BOUNDARY | One complete revision with exact edits | V2–V3 |
| 3 | CR4–5 · GW-FR-096-LIFECYCLE-AUTHORITY-DISPOSITION, GW-FR-098-READINESS-AUTHORITY-TOPOLOGY-REVIEW, GW-FR-207-PROPOSAL-AUTHORITY-BOUNDARY, GW-FR-001-GOVERNED-LIFECYCLE | Equivalent registration, one settled set and independent R3 review of scope and proof timing with executable admission preserved | V4–V6 and addendum checks 1–4 |
| 4 | CR1–5 · GW-FR-068-LIVE-SAFE-MARKDOWN-PREVIEW and the step 2–3 owners | One Review surface using the admitted revision | V1–V4, V6 |
| 5 | CR6–8 · step 1 owners and GW-FR-082-REPOSITORY-AND-DOCUMENT-CONTINUITY | Converted current material admitted without the converter | V2, V7 |

### 1. Integrate the current schema across every reader

- Change `contracts.ts` and `work-item-source.ts` together. Use catalog membership to resolve kind, stage and template in discovery, SQLite readback, provider context, authority selection and PLAN admission. Preserve current Investigation and Audit semantics. Remove productive predecessor branches and delivery checks based on a version suffix.
- Move the existing pure top-level Markdown span calculation from `DocumentChangeView.tsx` to `core/markdown-blocks.ts`. Both template validation and display use this result. Do not import React or a UI module into core. Keep document source unchanged.
- **Exit:** carry a current source from discovery through R2 ownership validation, DESIGN context, PLAN document validation and R3 section admission. Verify that an empty review-only block fails executable admission. A fenced heading is inert. A missing or duplicate section fails. Retired input is refused before mutation. Pass the ordered section spans and current tuples to step 2.

### 2. Integrate conversation, revision and consent identity

- Extend the existing R3 proposal in `contracts.ts`. In `stage.ts` capture the admitted lineage, current head and exact upstream tuples once. Feed them to `stage-prompt.ts`, normal and format-repair projection in `provider-contract.ts`, and pure batch admission in `stage-admission.ts`. Recheck the head before persistence. `stage-feedback.ts` reconstructs causal input from the same events.
- Remove the finding-specific input trigger in `canonical.ts` and its consumers. An explanation keeps the head. A question suspends acceptance. A revision replaces the whole head and all edits. Separate explicit zero from a missing response. Never infer coverage or consent from chat wording.
- **Exit:** trace five findings to six to four. Confirm removed effects disappear even on a shared document, a superseded digest refuses and a precise answer cannot satisfy a different question. The sole handoff is the persisted proposal, current sequence and reviewed digest. No draft store or per-finding state.

### 3. Integrate publication, recovery and independent reassessment

- Carry step 2 identity through `server.ts` to guarded `submitReadinessRepair`. Extend the existing `DraftHeadInput` with observed decisions. Build it consistently in `run-history.ts`, stage currentness, cancellation, Save, runtime and browser observation. Use the same core head and closure decision during approval and restart. Missing observations never mean no pending effect.
- In `runtime.ts` resolve the producer across the linked history. Use `daemon/registration.ts` to include the affected documents, sources and manifest in the same ordered claim across WorkItems, including during restart. Use `shell/registration.ts` for exact TOML insertion. Apply the same registration checks at R2 and R3 before consent. Live publication and `reconcilePendingArtifactProposals` use the same guarded writer.
- Apply §§11–12 in `proposal-publication.ts`, `authority.ts` and the SQLite transaction owner. Resolve the combined package, revalidate unchanged dependents against changed inputs without writing them, publish the manifest last and verify every member. Persist outputs before dependency edges. The receipt closes the R3 intent. All observers must agree even when the producer and accepting Run differ. No synthetic adoption of the R3 file.
- Reuse the coordinator's existing startup reconciliation and ready-root tick. Extend `recoverStageContinuation` in `stage.ts` before ordinary wake selection. Use the §11.2 receipt check in every start ingress and the same Run insertion transaction. Keep `coordinator.ts` as the caller. No reverse import, second scheduler or browser-triggered review.
- **Exit:** interrupt before consent, after one file, after receipt and after Run insertion. Verify no effects before consent, no competing path mutation, one settlement and one receipt-linked start. A foreign edit stops recovery. Repeated calls return the same result. Supply authoritative observations to step 4.

### 4. Integrate one conversation and one Review

- `WorkbenchDialogueMessage` renders both speakers from original strings. Update its consumers together. Reuse the safe renderer for drafts and step 1 section spans for findings. Remove the independent heading scan and raw prose containers. Preserve literal source and explicit change inspection.
- In `useWorkItemObservation.ts` and `WorkItemWorkspace.tsx` join the Run, decision sequence and supersession head before rendering. Use existing exact artifact reads by member ArtifactRef for bases and the same proposal's content for previews. Bind all observations to the selected head. Never reuse the outer R3 file as an upstream base. Drop stale responses.
- Show the same exact registration diff in ordinary R2 review and `ReadinessWorkspace.tsx`. Identify revalidations separately from file writes. Submit one whole-revision command through `http.ts`. The existing Advance command stays separate. Preserve earlier attempts and unsent text on refresh and successor selection.
- **Exit:** demonstrate both senders, drafts and six readable descriptions, inspect every target, accept the revision once, observe the independent review and send another message at zero. Advance alone progresses. No client-side recovery or second composer.

### 5. Integrate offline conversion and cutover

- The separate `scripts/convert-work-items.ts` entry point consumes step 1 validators and the current observation and evidence contracts from steps 2–4. Apply [the conversion sequence](solution-design.md#external-conversion-of-existing-workitems) and §32. The tool alone reads predecessor WorkItem formats. The installer checks current readiness without invoking or importing the tool.
- Move retained proposal interpretation out of `core/markdown-proposal.ts` and historical Git scratch application out of `shell/proposal-patch.ts` into converter-only code. Keep `readProposalBase`, current content proof, staging custody and the unrelated `patchPaths` dependency of candidate verification intact. Use the existing release archive's tracked script distribution. Verify compiler-resolved application imports cannot reach the tool and old installation layout relocation accepts already converted content.
- **Exit:** compare the preview and resulting inventory by identity in an isolated installation. Check archived and completed items, the AWB layout, original evidence, interrupted conversion, repeated conversion and foreign changes. Remove the tool from the application environment. Verify discovery, historical inspection, chat, acceptance and advancement on current material. Never use live WorkItems as verification fixtures.

## Module ownership/decomposition constraints and architecture-feedback checkpoints

Follow GW-DOC-TECHNICAL-ARCHITECTURE §§5–8, 14 and 30. Keep section parsing, revision and receipt decisions pure. Shell owns file and database effects. The daemon owns guards and transactions. The browser consumes admitted observations. Only the external tool interprets retired WorkItem formats. Check compiler-resolved dependency direction and semantic ownership for each changed boundary. A same-layer split follows GW-DOC-CANONICAL-CONTRACTS §37.7. Stop for a changed responsibility, contract or additional effect.

Update each producer and all affected consumers together. Never bridge steps with legacy readers or permissive types. Before moving to the next step check the changed dependencies and request `typecheck`, plus `build` after the UI change in step 4. Resolve failures in place. Step 5 flows directly into the required final gates, including `typecheck` and `build`.

## Expected production and test/validation surface

Use only the paths in the task block. For external collaboration the coordinator integrates the shared diff and assigns each path to one writer.

| External writer | Listed paths | Work |
|---|---|---|
| Coordinator | `src/core/`, `src/daemon/`, `src/shell/` | Steps 1–3. Supply the shared parser and contracts to the UI. Remove obsolete readers and patch fallback as the converter takes over in step 5. |
| UI specialist | `ui/src/` | Adapt consumers alongside each contract change, then complete Review in step 4. |
| Conversion specialist | `scripts/convert-work-items.ts`, `src/installer.ts` | Step 5. Isolate old formats in the tool and check readiness in the installer. |

The coordinator runs authorized checks on the integrated change. Keep the manifest and protected verification material outside builder writes under GW-DOC-CANONICAL-CONTRACTS §37.7. GW-DOC-AGENT-OPERATING-RULES governs test permission.

## Required deletions/replacements

Remove runtime predecessor WorkItem readers, version-suffix dispatch, fieldless draft admission, historical patch fallback, single-target repair requests, rationale input, per-proposal reject controls in Readiness, verdict-heading guesses and prose rendered as code. Retain ordinary proposal decisions, governed Return, authority checks, exact source inspection, historical evidence and sign-off.

## Completion evidence

Use the candidate diff, compiler-resolved dependencies and recorded gate results for independent review under GW-DOC-VALIDATION-STANDARD. Include before/after document identities, receipt and successor counts, and the converter's inventory comparison. Identify any variance or unavailable proof. No separate handoff reports.

## Minimum-change forecast

Change the delivery pins, R2 and R3 proposal and settlement data, receipt link, existing repair command and Markdown presentation. Reuse the writer, transaction, scheduler and installer. Keep conversion standalone. No new workflow, endpoint, dependency or migration framework. Apply GW-DOC-MINIMUM-CHANGE.

## Verification contract

### Before signing

For A4 distinguish deterministic refusals, scripted workflow effects and independent reviewer judgment. The [addendum behaviors](solution-design-addendum.md#behavioral-checks) are expected results. The rows below identify where to extend existing checks under GW-DOC-AGENT-OPERATING-RULES. They make no claim that the new cases already pass.

For independent evidence use an authorized clean R3 assessment of the unchanged example. Inspect the actual input to exclude the previous conversational correction and expected answers. Do not steer the reviewer, replay earlier stages or modify live data to manufacture the baseline. If that baseline is unavailable, report independent detection as unverified. After explicit acceptance verify the persisted documents, bindings, single receipt and fresh assessment. Record detection and post-publication verification separately. Stop in R3.

For the encompassing delivery, verify checkpoint support on the signing baseline with `WF-J01 source-backed browser journey reaches verified completion` in `tests/workflow-browser-journey.test.ts`. Confirm the builder requests the signed gate, the coordinator records its result and the same Run and session continue under GW-DOC-CANONICAL-CONTRACTS §37.6. Resolve the final scope and gate inputs against that baseline.

### Behavioral tests alongside implementation

Seven Readiness checks share `repairFixture` in `tests/stage-readiness-repair.test.ts`. Adapt it once for whole revisions and update its callers with the contract change. TypeScript includes tests, so move any required caller changes into the first step that changes their types. Preserve intentional predecessor inputs for conversion and refusal checks.

| Step | Check | Behavior to verify |
|---|---|---|
| A1 | `R2-INTENT-TRACE` · `tests/readiness-intent.test.ts` | Check Change and Defect source ranges and exclusions. Refuse a premature task binding. A valid range alone does not prove intent. |
| A1 | `R3-PREREQUISITE-SCOPE` · `tests/readiness-intent.test.ts` | Exercise input without a proposal. Refuse contradictory categories and unbound execution requests before waiting. Admit genuine clarification, a separate decision and a prerequisite for an authorized task. |
| A3 | `R3-SCOPE-CLEAR` · `tests/readiness-intent.test.ts` | Reject an unrelated edit leaving the cited defect intact, unresolved deviations on CLEAR and missing task coverage. Check actual removal, replacement and a missing declaration supplied at its destination. |
| A1–A4 | `R3-DOCUMENT-REVIEW` · `tests/readiness-scope.test.ts` | Correct an unauthorized deletion task into a procedure with no delegated work. Preserve the source on both turns, reassess once and remain in R3 without approval. |
| A1 | `R3-DELIVERY-BOUNDARY` · `tests/readiness-scope.test.ts` | Admit a complete executable task. Reject an empty delivery, a missing gate and a missing criterion proof. |
| A1–A4 | `R3-MIXED-SCOPE` · `tests/readiness-scope.test.ts` | Retain the procedure and later checks. Delegate only report creation. Include a plausible but wrong classification in the material to challenge. Do not supply the answer to the independent review. |
| A2–A4 | `R3-REGISTRATION` · `tests/readiness-registration.test.ts` | Exercise both omissions in addendum check 1 together with a scope correction. Compare R2 and R3 results, verify only the missing binding is added and inspect actual persisted dependencies. Include registration alone and a conflicting owner. |
| A3–A4 | `R3-REGISTRATION-RECOVERY` · `tests/readiness-registration.test.ts` | Refuse stale consent before writes. Interrupt settlement after publication, retry twice and prove one binding, one receipt and no duplicate manifest replacement. |
| 1 | `r3-rp-input` · `tests/stage-command-input.test.ts` | Update the LC-P04 schema fixture. Preserve open chat, exact question binding and refusal of stale answers. |
| 2–3 | `r3-rp-proposal`, `r3-rp-consent` | V3–V4. Replace the complete revision after chat in step 2. In step 3 accept exactly the displayed set without justification and reject stale versions. |
| 3 | `r3-rp-settlement`, `r3-rp-recovery` · `tests/stage-publication-recovery.test.ts` | V4–V5. Apply all four findings across shared and distinct targets. Interrupt between writes, retry repeatedly, verify one receipt, preserve unrelated bytes and refuse foreign edits. |
| 3 | `r3-rp-review`, `r3-rp-approval` · `tests/workflow-r3-signoff-return.test.ts` | V6. Observe one automatic fresh review without starting it from the test. Preserve chat at zero, require explicit Advance and reject stale sign-off. Verify the downstream package. |
| 4 | `r3-rp-readiness-ui` · `tests/workflow-r3-repair-review.test.ts` | V1–V2. Render both speakers, drafts, legitimate code and six complete descriptions safely. Exercise **Accept findings** once. |
| 5 | `r3-conversion` · `tests/convert-work-items.test.ts` | V7. Compare identities, history, evidence and decisions before and after conversion. Interrupt, resume and repeat. Remove the converter and prove current operation and refusal of retired input. |

Recheck failures at the affected boundary. Verify the exact integrated candidate under GW-DOC-CANONICAL-CONTRACTS §§13, 37–40. Cite shared evidence once per distinct target.

## Canonical order-tasks block

```order-tasks
{
  "version": 1,
  "tasks": [{
    "id": "CR-DELIVERY",
    "objective": "Deliver CR1–CR8 in one candidate with reviewed R2 and R3 registration, complete displayed-set acceptance, independent reassessment, Markdown conversation and separate conversion of existing WorkItems.",
    "dependsOn": [],
    "scope": [
      "tests/readiness-intent.test.ts",
      "tests/readiness-scope.test.ts", "tests/readiness-registration.test.ts",
      "src/daemon/registration.ts", "src/shell/registration.ts",
      "scripts/convert-work-items.ts", "src/installer.ts", "src/core/authority-selection.ts",
      "src/daemon/run-evidence.ts",
      "tests/lifecycle-completion.test.ts", "tests/lifecycle-transition.test.ts", "tests/r2-p3-structure.test.ts",
      "tests/stage-account-exclusion.test.ts", "tests/stage-account-switch.test.ts",
      "tests/stage-command-acceptance.test.ts", "tests/stage-command-decisions.test.ts", "tests/stage-command-governance.test.ts",
      "tests/stage-command-proposals.test.ts", "tests/stage-command-reconcile.test.ts", "tests/stage-command-recovery-input.test.ts",
      "tests/stage-command-return.test.ts", "tests/stage-command-save.test.ts", "tests/stage-command-start-input.test.ts",
      "tests/stage-hold-accept.test.ts", "tests/stage-hold-entry.test.ts", "tests/stage-hold-linked.test.ts", "tests/stage-hold-replacement.test.ts",
      "tests/stage-provider-cancel.test.ts", "tests/stage-provider-conformance.test.ts", "tests/stage-provider-controls.test.ts",
      "tests/stage-recovery-capture.test.ts", "tests/stage-recovery-ordering.test.ts", "tests/stage-recovery-races.test.ts",
      "tests/stage-retained-consent.test.ts", "tests/stage-retained-holds.test.ts", "tests/stage-retained-model.test.ts",
      "tests/stage-retained-recovery.test.ts", "tests/workflow-requirements-retry.test.ts",
      "src/core/canonical.ts", "src/core/contracts.ts", "src/core/execution.ts",
      "src/core/governance.ts", "src/core/markdown-blocks.ts", "src/core/markdown-proposal.ts",
      "src/core/provider-contract.ts", "src/core/stage-admission.ts", "src/core/work-item-source.ts", "src/core/workflow-observation.ts",
      "src/daemon/approval-authority.ts", "src/daemon/authority.ts", "src/daemon/proposal-publication.ts",
      "src/daemon/run-control.ts", "src/daemon/run-history.ts", "src/daemon/runtime.ts", "src/daemon/coordinator.ts", "src/daemon/stage.ts",
      "src/daemon/stage-currentness.ts", "src/daemon/stage-feedback.ts", "src/daemon/stage-prompt.ts",
      "src/daemon/stage-save.ts", "src/daemon/stage-settlement.ts",
      "src/shell/proposal-patch.ts", "src/shell/installer-database.ts",
      "ui/src/ActivityWorkspace.tsx", "ui/src/DocumentChangeView.tsx", "ui/src/ReadinessWorkspace.tsx",
      "ui/src/WorkItemWorkspace.tsx", "ui/src/WorkItemContext.tsx", "ui/src/RunEventTimeline.tsx",
      "ui/src/http.ts", "ui/src/primitives/WorkbenchDialogue.tsx", "ui/src/run-event-presentation.ts",
      "ui/src/theme.css", "ui/src/useWorkItemObservation.ts", "ui/src/workbench-presentation.ts",
      "ui/src/PreSignoffStageWorkspace.tsx", "ui/src/ProposalReview.tsx",
      "tests/stage-command-input.test.ts", "tests/stage-readiness-repair.test.ts", "tests/stage-publication-recovery.test.ts",
      "tests/workflow-r3-signoff-return.test.ts", "tests/workflow-r3-repair-review.test.ts", "tests/workflow-browser-journey.test.ts", "tests/convert-work-items.test.ts"
    ],
    "exclusions": [],
    "changeSurface": [
      "tests/readiness-intent.test.ts",
      "tests/readiness-scope.test.ts", "tests/readiness-registration.test.ts",
      "src/daemon/registration.ts", "src/shell/registration.ts",
      "scripts/convert-work-items.ts", "src/installer.ts", "src/core/authority-selection.ts",
      "src/daemon/run-evidence.ts",
      "tests/lifecycle-completion.test.ts", "tests/lifecycle-transition.test.ts", "tests/r2-p3-structure.test.ts",
      "tests/stage-account-exclusion.test.ts", "tests/stage-account-switch.test.ts",
      "tests/stage-command-acceptance.test.ts", "tests/stage-command-decisions.test.ts", "tests/stage-command-governance.test.ts",
      "tests/stage-command-proposals.test.ts", "tests/stage-command-reconcile.test.ts", "tests/stage-command-recovery-input.test.ts",
      "tests/stage-command-return.test.ts", "tests/stage-command-save.test.ts", "tests/stage-command-start-input.test.ts",
      "tests/stage-hold-accept.test.ts", "tests/stage-hold-entry.test.ts", "tests/stage-hold-linked.test.ts", "tests/stage-hold-replacement.test.ts",
      "tests/stage-provider-cancel.test.ts", "tests/stage-provider-conformance.test.ts", "tests/stage-provider-controls.test.ts",
      "tests/stage-recovery-capture.test.ts", "tests/stage-recovery-ordering.test.ts", "tests/stage-recovery-races.test.ts",
      "tests/stage-retained-consent.test.ts", "tests/stage-retained-holds.test.ts", "tests/stage-retained-model.test.ts",
      "tests/stage-retained-recovery.test.ts", "tests/workflow-requirements-retry.test.ts",
      "src/core/canonical.ts", "src/core/contracts.ts", "src/core/execution.ts",
      "src/core/governance.ts", "src/core/markdown-blocks.ts", "src/core/markdown-proposal.ts",
      "src/core/provider-contract.ts", "src/core/stage-admission.ts", "src/core/work-item-source.ts", "src/core/workflow-observation.ts",
      "src/daemon/approval-authority.ts", "src/daemon/authority.ts", "src/daemon/proposal-publication.ts",
      "src/daemon/run-control.ts", "src/daemon/run-history.ts", "src/daemon/runtime.ts", "src/daemon/coordinator.ts", "src/daemon/stage.ts",
      "src/daemon/stage-currentness.ts", "src/daemon/stage-feedback.ts", "src/daemon/stage-prompt.ts",
      "src/daemon/stage-save.ts", "src/daemon/stage-settlement.ts",
      "src/shell/proposal-patch.ts", "src/shell/installer-database.ts",
      "ui/src/ActivityWorkspace.tsx", "ui/src/DocumentChangeView.tsx", "ui/src/ReadinessWorkspace.tsx",
      "ui/src/WorkItemWorkspace.tsx", "ui/src/WorkItemContext.tsx", "ui/src/RunEventTimeline.tsx",
      "ui/src/http.ts", "ui/src/primitives/WorkbenchDialogue.tsx", "ui/src/run-event-presentation.ts",
      "ui/src/theme.css", "ui/src/useWorkItemObservation.ts", "ui/src/workbench-presentation.ts",
      "ui/src/PreSignoffStageWorkspace.tsx", "ui/src/ProposalReview.tsx",
      "tests/stage-command-input.test.ts", "tests/stage-readiness-repair.test.ts", "tests/stage-publication-recovery.test.ts",
      "tests/workflow-r3-signoff-return.test.ts", "tests/workflow-r3-repair-review.test.ts", "tests/workflow-browser-journey.test.ts", "tests/convert-work-items.test.ts"
    ],
    "acceptanceRefs": [
      "GW-FR-096-LIFECYCLE-AUTHORITY-DISPOSITION",
      "GW-FR-068-LIVE-SAFE-MARKDOWN-PREVIEW", "GW-FR-221-READINESS-REVIEW-HIERARCHY",
      "GW-FR-242-DIALOGUE-REPLY-CONTEXT", "GW-FR-207-PROPOSAL-AUTHORITY-BOUNDARY",
      "GW-FR-001-GOVERNED-LIFECYCLE", "GW-FR-098-READINESS-AUTHORITY-TOPOLOGY-REVIEW",
      "GW-FR-011-VERSIONED-AUTHORING-SCHEMAS", "GW-FR-082-REPOSITORY-AND-DOCUMENT-CONTINUITY"
    ],
    "gateIds": ["dependency-lock","typecheck","build","r3-rp-input","r3-rp-proposal","r3-rp-consent","r3-rp-settlement","r3-rp-recovery","r3-rp-review","r3-rp-approval","r3-rp-readiness-ui","r3-conversion",
      "r3-document-review","r3-delivery-boundary","r3-mixed-scope","r3-registration","r3-registration-recovery",
      "r2-intent-trace","r3-prerequisite-scope","r3-scope-clear"],
    "operationIds": [],
    "criterionProofs": [
      {"acceptanceRef":"GW-FR-068-LIVE-SAFE-MARKDOWN-PREVIEW","targets":[{"kind":"GATE","id":"r3-rp-readiness-ui"}]},
      {"acceptanceRef":"GW-FR-221-READINESS-REVIEW-HIERARCHY","targets":[{"kind":"GATE","id":"r3-rp-readiness-ui"},{"kind":"GATE","id":"r3-rp-review"}]},
      {"acceptanceRef":"GW-FR-242-DIALOGUE-REPLY-CONTEXT","targets":[{"kind":"GATE","id":"r3-rp-input"},{"kind":"GATE","id":"r3-rp-proposal"}]},
      {"acceptanceRef":"GW-FR-207-PROPOSAL-AUTHORITY-BOUNDARY","targets":[{"kind":"GATE","id":"r3-rp-consent"},{"kind":"GATE","id":"r3-rp-settlement"},{"kind":"GATE","id":"r3-rp-recovery"}]},
      {"acceptanceRef":"GW-FR-001-GOVERNED-LIFECYCLE","targets":[{"kind":"GATE","id":"r3-rp-review"},{"kind":"GATE","id":"r3-rp-approval"}]},
      {"acceptanceRef":"GW-FR-096-LIFECYCLE-AUTHORITY-DISPOSITION","targets":[{"kind":"GATE","id":"r3-registration"},{"kind":"GATE","id":"r3-registration-recovery"}]},
      {"acceptanceRef":"GW-FR-098-READINESS-AUTHORITY-TOPOLOGY-REVIEW","targets":[{"kind":"GATE","id":"r3-rp-proposal"},{"kind":"GATE","id":"r3-rp-review"},{"kind":"GATE","id":"r3-document-review"},{"kind":"GATE","id":"r3-delivery-boundary"},{"kind":"GATE","id":"r3-mixed-scope"},{"kind":"GATE","id":"r2-intent-trace"},{"kind":"GATE","id":"r3-prerequisite-scope"},{"kind":"GATE","id":"r3-scope-clear"}]},
      {"acceptanceRef":"GW-FR-011-VERSIONED-AUTHORING-SCHEMAS","targets":[{"kind":"GATE","id":"typecheck"},{"kind":"GATE","id":"r3-rp-proposal"},{"kind":"GATE","id":"r3-conversion"}]},
      {"acceptanceRef":"GW-FR-082-REPOSITORY-AND-DOCUMENT-CONTINUITY","targets":[{"kind":"GATE","id":"r3-conversion"}]}
    ],
    "authorityRefs": [
      "GW-FR-096-LIFECYCLE-AUTHORITY-DISPOSITION",
      "GW-DOC-SYSTEMS-GOVERNANCE-PYRAMID-V1","GW-DOC-MINIMUM-CHANGE","GW-DOC-AGENT-OPERATING-RULES",
      "GW-DOC-WORK-LIFECYCLE","GW-DOC-LIFECYCLE-CONTEXT","GW-DOC-SPECIFICATION-STANDARD","GW-DOC-VALIDATION-STANDARD",
      "GW-DOC-WORK-ITEM-DOCUMENT-SYSTEM","GW-DOC-MARKDOWN-WORKBENCH","GW-DOC-WORKBENCH-UX","GW-DOC-INSTALLATION-READINESS",
      "GW-DOC-TECHNICAL-ARCHITECTURE","GW-DOC-WORKBENCH-COMPONENT-ARCHITECTURE","GW-DOC-WORKBENCH-THEME",
      "GW-DOC-TECHNICAL-DECISIONS","GW-DOC-CANONICAL-CONTRACTS"
    ],
    "concernIds": ["core","daemon","foundation","shell","ui","verification"]
  }]
}
```
