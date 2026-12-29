<!-- Order template: change-plan-v2; authority: GW-DOC-LIFECYCLE-CONTEXT-V2, GW-DOC-CANONICAL-CONTRACTS-V2, GW-DOC-SPECIFICATION-STANDARD-V2, GW-DOC-LIFECYCLE-CONTEXT, GW-DOC-CANONICAL-CONTRACTS, GW-DOC-SPECIFICATION-STANDARD, GW-DOC-TECHNICAL-ARCHITECTURE, GW-DOC-VALIDATION-STANDARD, GW-DOC-AGENT-OPERATING-RULES, GW-DOC-MINIMUM-CHANGE -->
# Conversational Readiness implementation plan

**Unsigned refactoring proposal** · [Request](work-request.md) · [Requirements](requirements.md) · [Design](solution-design.md) · [Gap analysis and design changes](solution-design-addendum.md) · Baseline `85f5c8be`

## Exact task units/dependencies/objectives

### Readiness refactoring

Keep one review, one displayed set of findings and one acceptance action. Reuse that review after publication. CR8 applies only to continuity across the CR4–CR5 evidence change. The [original rollout plan](https://github.com/pontivus-com/order/blob/85f5c8be/docs/order/work-items/work_faaf0df4-97e7-4f2a-a060-4fdcbcd7146e/implementation-plan.md) is provenance.

| planTaskId | Independent on Approval.baselineCommit | Task-local authority | Dependencies | Change and owner | Verification and overlap |
|---|---|---|---|---|---|
| CR-READINESS | Yes | CR4, CR5, CR8 and the [addendum](solution-design-addendum.md#requirement-to-solution-map) | None | Core admission, daemon integration, standalone conversion and tests | One candidate. A1 and A2 share the prompt. A3 uses their results. A4 verifies the candidate. |

### A1 — Simplify the review and input handling

- Consolidate the repeated scope, coverage and proof instructions in `stage-prompt.ts` into one review sequence. Compare the request with the documents, identify omitted obligations, then assess what is needed now. Use the same sequence on a fresh assessment. Preserve the exact source, exclusions and current authority on every turn.
- Apply GW-DOC-CANONICAL-CONTRACTS §§10–11.2 and 37.3 and GW-DOC-LIFECYCLE-CONTEXT to the producer and consumers together. Keep one schema in `contracts.ts` and one projection in `provider-contract.ts` for first responses and format repair. Remove dead range and index validation from `work-item-source.ts` and `stage-admission.ts`. Preserve source freshness and the existing PLAN parser.
- In `scripts/convert-work-items.ts` extend `retainHistory` for the [two affected event types](solution-design-addendum.md#compatibilitypreservation). Reuse the recovery set and current validators. Ship the tool with the contract change. Verify conversion before activating against affected data. This task grants no live migration.
- In `stage.ts` resolve the current task for an execution prerequisite even without a proposal. Core checks the binding before waiting for input. A missing fact or genuine outside decision uses the existing question path. If the draft expands a clear request, return the discrepancy for correction. Check this last judgment independently in A4.

### A2 — Complete the existing requirement comparison

- Extend `unregisteredRequirements` in `governance.ts` into the single comparison consumed at R2 and R3. Remove the daemon filename filter and the old unbound-only branch. Use the admitted P3 bytes, `declaredRequirementKeys`, `projectRequirementOwners` and the manifest. Apply the [initial, malformed and populated ledger rules](solution-design-addendum.md#2-establish-applicability-and-registration).
- Surface missing ledger rows independently of missing bindings. For applicable obligations repair the missing row, the missing binding or both. Request no change when both are current. Resolve duplicates and conflicting owners before publication. Preserve private and unrelated material. Reuse `requireEligibleRegistration` for additions and `requireRequirementCoverage` for the resulting DESIGN and PLAN. No automatic registration.

### A3 — Reuse one correction check at preview and consent

- Extend the deviation check in `requireScopeEvidence` under GW-DOC-CANONICAL-CONTRACTS §11.1. Reuse `pinnedMarkdownBlocks` for exact positions and `markdownSections` for section identity. Use the established validators for missing declarations, bindings and sections. The reviewer judges changes within a section, moved or ambiguous text and whether the combined replacement resolves each discrepancy.
- Keep `validateReadinessEdits` as the entry point at preview and consent. Recheck fresh inputs under the existing guards. Replace the local ordering array in `stage.ts` with `stageRank`. Preserve unchanged dependent revalidation, one replacement per owner and registration-only acceptance. Reuse the existing writer, receipt and independent R3 start.

### A4 — Verify the combined behavior

Apply the [verification contract](#verification-contract) to the integrated changes. Keep the existing shared fixtures. Remove their default assumption that every request delegates execution. Script provider responses only to test Order's handling of them. Report independent reviewer performance separately.

## Requirement/design traceability

| Gap | Requirement | Owner and step |
|---|---|---|
| G1, G3 · intent and prerequisites | CR5 · GW-FR-098-READINESS-AUTHORITY-TOPOLOGY-REVIEW | A1 · reviewer assesses meaning, core checks admitted facts |
| G2 · omitted requirements | CR4 · GW-FR-096-LIFECYCLE-AUTHORITY-DISPOSITION | A2 · core compares declarations and bindings |
| G4 · ineffective corrections | CR4 · GW-FR-207-PROPOSAL-AUTHORITY-BOUNDARY | A3 · core checks material, daemon reuses publication |
| G5 · independent proof | CR5 · GW-FR-001-GOVERNED-LIFECYCLE and GW-FR-098-READINESS-AUTHORITY-TOPOLOGY-REVIEW | A4 · integrated tests and independent assessment |
| Retained events | CR8 · GW-FR-082-REPOSITORY-AND-DOCUMENT-CONTINUITY | A1 and A4 · standalone conversion and current readback |

The remaining [Requirements](requirements.md#functional-authority-disposition-ledger) owners constrain preservation of chat, Markdown and current formats.

## Module ownership/decomposition constraints and architecture-feedback checkpoints

Use the [existing boundaries](solution-design-addendum.md#technical-requirementsarchitecture). Keep decisions pure, reads and sequencing in the daemon and physical effects behind existing shell operations. No new state, persistence layer, browser authority or workflow branch. Return unresolved authority changes to their owner.

### Delegation within CR-READINESS

Run the three subagents in parallel in the shared checkout. Each owns only the listed files within the task scope. Test ownership applies to authorized changes only.

| Owner | Exclusive files | Handoff |
|---|---|---|
| Core subagent · A1, A3 | `contracts.ts`, `provider-contract.ts`, `work-item-source.ts`, `stage-admission.ts`, `readiness-intent.test.ts` | Share the evidence shape and admission signature with all consumers before integration. |
| Requirements subagent · A1, A2 | `governance.ts`, `stage-prompt.ts`, `readiness-registration.test.ts` | Own both prompt changes. Confirm the R2 and R3 inputs with the coordinator. |
| Conversion subagent · A1, A4 | `convert-work-items.ts`, `convert-work-items.test.ts` | Verify both event shapes against the core change before cutover. |
| Coordinator · A1, A3, A4 | `stage.ts`, `stage-settlement.ts`, `workflow-browser-journey.test.ts`, `readiness-scope.test.ts`, `workflow-r3-signoff-return.test.ts` | Integrate admission and shared fixtures, check compiler-resolved dependencies, coordinate verification once and commit the combined change. |

## Expected production and test/validation surface

The single block below lists the forecast. A1 owns the contract consumers and prompt. A2 supplies the core comparison to that prompt. A3 changes admission and its integration. A4 updates only the affected fixtures and assertions under GW-DOC-AGENT-OPERATING-RULES. Preserve protected verification material under GW-DOC-CANONICAL-CONTRACTS §37.7.

## Required deletions/replacements

| Remove | Retain or reuse |
|---|---|
| Exhaustive provider-generated outcome and exclusion offsets, delegated flags and task-to-outcome indices | Exact admitted source, actual PLAN task and requirement references, independent review of excluded and missing work |
| Duplicate question labels and repeated review instructions | Existing input categories, current task reference for execution prerequisites, one scope assessment |
| Unbound-only candidate discovery and duplicate filename selection | One declaration comparison at both stages |
| Whole-file inequality as the only correction check and local lifecycle ordering | Exact bases, existing deviation citations, section checks, semantic review and canonical stage order |

## Completion evidence

Record the exact candidate, changes, check results, publication and reassessment observations. Report a missing clean baseline or an unavailable independent assessment as unverified. A green scripted check cannot establish that the reviewer recognized the original defect.

## Minimum-change forecast

Keep document validation separate from executable admission. Limit predecessor handling to the standalone converter. Preserve consent, publication, recovery, sign-off, installer and UI behavior.

## Verification contract

Use the existing named checks below for the [behavioral examples](solution-design-addendum.md#behavioral-checks). These are planned assertions. Follow the repository's test authorization and execution limits.

| Step | Existing checks | Decisive observation |
|---|---|---|
| A1, A4 | R3-CONVERSION | With the intake already current, convert both prior event shapes. Cover clarification, decision and task questions, linked answers and proposals with receipts. Verify immutable originals, current readback without the tool, unchanged identities and no replay. Reject malformed history before writes. Repeat without changes. |
| A1 | R2-INTENT-TRACE, R3-PREREQUISITE-SCOPE | Change and Defect preserve current intent and exclusions. On first response and format repair reject a stale source, retired evidence fields, a task binding on a proposal or deviations on a question. Before waiting, refuse a blank or foreign task or a missing or empty PLAN for a task question. Accept genuine clarification, a separate decision and an eligible task question. |
| A1 | R3-DOCUMENT-REVIEW, R3-DELIVERY-BOUNDARY, R3-MIXED-SCOPE | Preserve the procedure, reject empty executable delivery and delegate only the requested separate output in a mixed request. Distinguish missing checks from results due later. |
| A2 | R3-REGISTRATION | Start with an untouched template. Distinguish malformed material. Compare ordinary and repaired packages with both omissions, unrelated and private rows, collision and binding-only cases. Verify exact keys and downstream dependencies. |
| A3 | R3-SCOPE-CLEAR, R3-RP-PROPOSAL, R3-RP-CONSENT | Reject an unrelated section change. Check insertion, replacement, deletion, moved and repeated text, shared targets and stale revisions. A revised set supersedes all prior effects. |
| A3–A4 | R3-REGISTRATION-RECOVERY, R3-RP-SETTLEMENT, R3-RP-RECOVERY | Interrupt after a document but before the manifest and separately after publication before settlement. Restart and retry. Preserve foreign bytes, issue one receipt and start one linked reassessment. |
| A4 | R3-RP-REVIEW | Fail reassessment after settlement. Retry only review. Preserve history, expose remaining findings and keep zero interactive without automatic advancement. |

**After integration**, verify types, formatting, lint, build and dependency direction. For independent review use the same procedure with two different requests. Reviewing it must not demand execution permission. Requesting its execution must expose an empty task list or missing delegated output. For mixed work omit one requested output while leaving the other valid. Challenge a plausible but unsupported permission request, an ineffective gate and an unrelated edit in the same section. If the reviewer misses any of these, the simplification has not passed.

Use a separately authorized clean Readiness assessment on the exact installed candidate for the [AWB example](solution-design-addendum.md#awb-acceptance-example). Exclude prior steering and expected answers from reviewer input. Only after explicit acceptance check persisted documents, bindings and fresh reassessment. No upstream replay, infrastructure work or advancement.

## Canonical order-tasks block

```order-tasks
{
  "version": 1,
  "tasks": [{
    "id": "CR-READINESS",
    "objective": "Simplify scope review, detect missing applicable requirements, verify combined corrections and preserve affected events through standalone conversion under CR4, CR5 and CR8.",
    "dependsOn": [],
    "scope": [
      "scripts/convert-work-items.ts", "tests/convert-work-items.test.ts",
      "src/core/contracts.ts", "src/core/provider-contract.ts", "src/core/work-item-source.ts",
      "src/core/stage-admission.ts", "src/core/governance.ts",
      "src/daemon/stage-prompt.ts", "src/daemon/stage.ts", "src/daemon/stage-settlement.ts",
      "tests/readiness-intent.test.ts", "tests/readiness-scope.test.ts", "tests/readiness-registration.test.ts",
      "tests/workflow-browser-journey.test.ts", "tests/workflow-r3-signoff-return.test.ts"
    ],
    "exclusions": [],
    "changeSurface": [
      "scripts/convert-work-items.ts", "tests/convert-work-items.test.ts",
      "src/core/contracts.ts", "src/core/provider-contract.ts", "src/core/work-item-source.ts",
      "src/core/stage-admission.ts", "src/core/governance.ts",
      "src/daemon/stage-prompt.ts", "src/daemon/stage.ts", "src/daemon/stage-settlement.ts",
      "tests/readiness-intent.test.ts", "tests/readiness-scope.test.ts", "tests/readiness-registration.test.ts",
      "tests/workflow-browser-journey.test.ts", "tests/workflow-r3-signoff-return.test.ts"
    ],
    "acceptanceRefs": [
      "GW-FR-082-REPOSITORY-AND-DOCUMENT-CONTINUITY",
      "GW-FR-096-LIFECYCLE-AUTHORITY-DISPOSITION", "GW-FR-098-READINESS-AUTHORITY-TOPOLOGY-REVIEW",
      "GW-FR-207-PROPOSAL-AUTHORITY-BOUNDARY", "GW-FR-001-GOVERNED-LIFECYCLE"
    ],
    "gateIds": [
      "dependency-lock", "typecheck", "build", "r3-conversion",
      "r2-intent-trace", "r3-prerequisite-scope", "r3-scope-clear",
      "r3-document-review", "r3-delivery-boundary", "r3-mixed-scope",
      "r3-registration", "r3-registration-recovery",
      "r3-rp-proposal", "r3-rp-consent", "r3-rp-settlement", "r3-rp-recovery", "r3-rp-review"
    ],
    "operationIds": [],
    "criterionProofs": [
      {"acceptanceRef":"GW-FR-082-REPOSITORY-AND-DOCUMENT-CONTINUITY","targets":[{"kind":"GATE","id":"r3-conversion"}]},
      {"acceptanceRef":"GW-FR-096-LIFECYCLE-AUTHORITY-DISPOSITION","targets":[{"kind":"GATE","id":"r3-registration"},{"kind":"GATE","id":"r3-registration-recovery"}]},
      {"acceptanceRef":"GW-FR-098-READINESS-AUTHORITY-TOPOLOGY-REVIEW","targets":[{"kind":"GATE","id":"r2-intent-trace"},{"kind":"GATE","id":"r3-prerequisite-scope"},{"kind":"GATE","id":"r3-scope-clear"},{"kind":"GATE","id":"r3-document-review"},{"kind":"GATE","id":"r3-delivery-boundary"},{"kind":"GATE","id":"r3-mixed-scope"}]},
      {"acceptanceRef":"GW-FR-207-PROPOSAL-AUTHORITY-BOUNDARY","targets":[{"kind":"GATE","id":"r3-rp-proposal"},{"kind":"GATE","id":"r3-rp-consent"},{"kind":"GATE","id":"r3-rp-settlement"},{"kind":"GATE","id":"r3-rp-recovery"}]},
      {"acceptanceRef":"GW-FR-001-GOVERNED-LIFECYCLE","targets":[{"kind":"GATE","id":"r3-rp-review"}]}
    ],
    "authorityRefs": [
      "GW-DOC-SYSTEMS-GOVERNANCE-PYRAMID-V1", "GW-DOC-MINIMUM-CHANGE", "GW-DOC-AGENT-OPERATING-RULES",
      "GW-DOC-WORK-LIFECYCLE", "GW-DOC-LIFECYCLE-CONTEXT", "GW-DOC-SPECIFICATION-STANDARD",
      "GW-DOC-TECHNICAL-ARCHITECTURE", "GW-DOC-CANONICAL-CONTRACTS", "GW-DOC-VALIDATION-STANDARD",
      "GW-DOC-WORK-ITEM-DOCUMENT-SYSTEM", "GW-DOC-MARKDOWN-WORKBENCH",
      "GW-FR-068-LIVE-SAFE-MARKDOWN-PREVIEW", "GW-FR-221-READINESS-REVIEW-HIERARCHY",
      "GW-FR-242-DIALOGUE-REPLY-CONTEXT", "GW-FR-011-VERSIONED-AUTHORING-SCHEMAS"
    ],
    "concernIds": ["core", "daemon", "foundation", "verification"]
  }]
}
```
