<!-- Order template: change-plan-v2; authority: GW-DOC-LIFECYCLE-CONTEXT-V2, GW-DOC-CANONICAL-CONTRACTS-V2, GW-DOC-SPECIFICATION-STANDARD-V2, GW-DOC-LIFECYCLE-CONTEXT, GW-DOC-CANONICAL-CONTRACTS, GW-DOC-SPECIFICATION-STANDARD, GW-DOC-TECHNICAL-ARCHITECTURE, GW-DOC-VALIDATION-STANDARD, GW-DOC-AGENT-OPERATING-RULES, GW-DOC-MINIMUM-CHANGE -->
# Conversational Readiness implementation plan

**Unsigned refactoring proposal** · [Request](work-request.md) · [Requirements](requirements.md) · [Design](solution-design.md) · [Chapter 5](solution-design-addendum.md#5-deterministic-readiness-refactoring) baseline `f4d69931` · [Chapter 6](solution-design-addendum.md#6-readiness-response-encoding) baseline `79700051` · [Chapter 7](solution-design-addendum.md#7-effective-readiness-review) baseline `4436d8c5`

## Exact task units/dependencies/objectives

### Readiness refactoring

Keep one review, one displayed set of findings and one acceptance action. Reuse the review process for independent reassessment after publication. CR8 protects retained evidence. The [original rollout plan](https://github.com/pontivus-com/order/blob/85f5c8be/docs/order/work-items/work_faaf0df4-97e7-4f2a-a060-4fdcbcd7146e/implementation-plan.md) is provenance.

| planTaskId | Independent on Approval.baselineCommit | Task-local authority | Dependencies | Change and owner | Verification and overlap |
|---|---|---|---|---|---|
| CR-READINESS | Yes | CR4, CR5, CR8 and the [addendum](solution-design-addendum.md#requirement-to-solution-map) | None | Core admission, daemon orchestration, shell transport, offline continuity and tests | A1–A4 supply the chapter 5 foundation. Integrate A5 and A6 in one candidate. |

Apply GW-DOC-CANONICAL-CONTRACTS §§10–11.2, 21, 25–26, 31, 34.6, 35.12 and 37.2 and GW-DOC-OPENCODE-INTEGRATION-V1 §§6–9. Implement A5 and A6 only. Before signing, register the two A6 resource paths and installer file below under the manifest’s foundation concern. Preserve the existing gates. The execution task cannot amend its own governing manifest.

### A1 — Simplify the review and input handling

- Retain `requireScopeEvidence` and its unique-section check. Derive required owners from existing citations and A2 discrepancies. Use the same source, question and PLAN checks across responses. Keep meaning and proof adequacy in the independent review.
- Verify [retained evidence](solution-design-addendum.md#compatibilitypreservation) through the existing offline `retainHistory` path. Change the converter only if the approved contract makes a retained shape incompatible. No live migration.

### A2 — Complete the existing requirement comparison

- In `governance.ts` share declaration, row and binding comparison between `requirementGaps` and `requireEligibleRegistration`. Use existing parsers and the [ledger rules](solution-design-addendum.md#2-establish-applicability-and-registration). Return the independent failures for A3. Preserve selection, uniqueness, source hash and remapping checks.
- Require both directions of the [external owner comparison](solution-design-addendum.md#5-deterministic-readiness-refactoring) at R2 and R3. Run `requireRequirementCoverage` on the resulting package. During automatic correction reject dropped requested keys, source substitutions and omitted required owners. Do not promote discovered candidates or bind later conversational revisions to withdrawn effects.

### A3 — Reuse one correction check at preview and consent

- Integrate A1 and A2 in `validateReadinessEdits`. Consolidate registration preparation and checks across `registration.ts`, `proposal-publication.ts` and `stage-settlement.ts` within one admission. Preserve ordinary R2 validation. Check declared owners against substantive edits and reject unresolved mechanical gaps, including on CLEAR.
- Move dependent selection from `stage.ts` to the existing closure comparison in `authority.ts`. Derive preview and receipt membership from the same decision. Preserve currentness checks at consent, publication and settlement.
- Project the §25 correction response in `contracts.ts` and `provider-contract.ts`. Use `stage-admission.ts` to distinguish invalid batches from eligible material failures and `stage.ts` to coordinate the follow-up. Supply feedback through `stage-prompt.ts`. Validate the entire replacement against the §34.6 comparison inputs and current material.
- In `opencode-turn.ts` derive the distinct correction ID, serialize the tool-disabled request and prohibit nested repair. In `provider-invocation.ts` verify trigger, kind, identity and evidence ordering. Persist PREPARED before dispatch and keep separate diagnostics. On restart never resend a prepared correction.

### A4 — Verify the combined behavior

Apply the [verification contract](#verification-contract) to the integrated changes. Update affected evidence in the existing shared fixtures. Script provider responses only to test Order's handling of them. Report independent reviewer performance separately.

### A5 — Integrate the Readiness response

Implement [chapter 6](solution-design-addendum.md#6-readiness-response-encoding) under its cited contracts in the existing shared checkout. The following custody replaces the chapter 5 allocation for A5.

1. **Core subagent** owns `src/core/provider-contract.ts` and any required reuse of field schemas in `src/core/contracts.ts`. Derive the header projection, contextual tag selection and pure assembly together. Share the exact inputs and failure distinctions with the coordinator and transport owner first.
2. **Coordinator** owns `src/daemon/stage.ts` and `src/daemon/stage-prompt.ts`. Bind the shared captured inputs, remove conflicting R3 output instructions and preserve original correction obligations. **Transport subagent** owns `src/shell/opencode-turn.ts` and `src/daemon/provider-invocation.ts`. In parallel implement rendering, strict framing, body hashing, error routing and identical evidence reconstruction for all three request kinds.
3. **Coordinator** owns the authorized test changes. Allow literal provider text through `tests/external-opencode-api.ts` without JSON stringification. Update the shared R3 journey responses and affected scope, registration, proposal and return fixtures. Replace the correction interceptor's assumptions that context text is a complete JSON event array and that the prompt requires echoed identities. Keep canonical event assertions and non-R3 mock behavior intact. Exercise independent wire samples without using the production renderer as the oracle.
4. **Coordinator** joins the changes through the existing admission path, verifies the [A5 observations](#verification-contract) and checks dependency direction. Keep the production change within steps 1–2. No changes to workflow progression, approval, settlement, storage, conversion or presentation.

### A6 — Align Readiness instructions, upgrade and recovery

Implement [chapter 7](solution-design-addendum.md#7-effective-readiness-review) with the A5 owners in the same checkout. Agree on the current authority selection and permitted request sequence first. Then work in parallel on these exclusive paths.

1. **Core subagent** owns `src/core/authority-selection.ts` and `src/core/stage-admission.ts`. Select the current R3 sections explicitly for review and include their sources in mandatory installation coverage. Keep `signedV4RuntimeRefs`, signed version detection and other stages unchanged. Decide the next permitted request once from §25 validation and verified prior kinds. Share that pure decision with dispatch and evidence verification.
2. **Continuity subagent** owns `resources/agent-instructions.json`, `resources/agent-skill-library.json` and `src/installer/legacy-conversion.ts`. Align the shipped Change and Defect R3 prompt and the planning skill’s R3 passages with S12 and §11.2. Distinguish supplying complete proposals from writing files. Preserve other roles and stages. Review the local adaptation, update its UTF-8 SHA-256 and retain upstream attribution, license and notices. Extend `convertAgentInstructionsForAdoption` for both prior definitions through the existing stopped expected-SHA write.
3. **Coordinator** also owns `src/daemon/authority.ts` and `src/daemon/run-evidence.ts`. Carry current instructions and pinned artifact evidence separately through context resolution, capture and A5 prompt assembly. Preserve exact references and freshness checks without filtering prose. Reuse `selectProjectEffectiveMethod` and `renderInstructionMethod`. In `stage.ts` replace the blanket format-repair veto with the core decision and rerun current material checks before correction.
4. **Transport subagent** uses the A5 files. Apply that decision in the guarded capture and `readConfirmedProviderTurnEvidence`. Verify the ordered §34.6 evidence and actual compared proposal digest. Pass the original deadline through all submissions. Preserve the same session, tool denial and subsequent permission restoration. Never launch format repair for correction output.
5. **Coordinator** verifies installation catalog coverage, signed closure isolation, assembled requests and the A6 observations below with A5. Keep historical bindings, approval, publication and the browser unchanged.

## Requirement/design traceability

| Gap | Requirement | Owner and step |
|---|---|---|
| G1, G3 · intent and prerequisites | CR5 · GW-FR-098-READINESS-AUTHORITY-TOPOLOGY-REVIEW | A1 · reviewer assesses meaning, core checks admitted facts |
| G2 · omitted requirements | CR4 · GW-FR-096-LIFECYCLE-AUTHORITY-DISPOSITION | A2 · core compares declarations and bindings |
| G4 · ineffective corrections | CR4 · GW-FR-207-PROPOSAL-AUTHORITY-BOUNDARY | A3 · core checks material, daemon reuses publication |
| G5 · independent proof | CR5 · GW-FR-001-GOVERNED-LIFECYCLE and GW-FR-098-READINESS-AUTHORITY-TOPOLOGY-REVIEW | A4 · integrated tests and independent assessment |
| G6 · response integrity | CR4, CR5, CR8 · GW-FR-207-PROPOSAL-AUTHORITY-BOUNDARY and GW-FR-082-REPOSITORY-AND-DOCUMENT-CONTINUITY | A5 · one R3 projection, exact request evidence and canonical admission |
| Retained events | CR8 · GW-FR-082-REPOSITORY-AND-DOCUMENT-CONTINUITY | A1 and A4 · standalone conversion and current readback |
| G7 · Effective review | CR4, CR5, CR8 · GW-FR-207-PROPOSAL-AUTHORITY-BOUNDARY and GW-FR-098-READINESS-AUTHORITY-TOPOLOGY-REVIEW under GW-FR-080-CONFIGURATION-CONTINUITY | A6 · current instructions, stopped adoption and ordered recovery |

The remaining [Requirements](requirements.md#functional-authority-disposition-ledger) owners constrain preservation of chat, Markdown and current formats.

## Module ownership/decomposition constraints and architecture-feedback checkpoints

Use the [existing boundaries](solution-design-addendum.md#technical-requirementsarchitecture). Keep decisions pure, reads and sequencing in the daemon and physical effects behind existing shell operations. No new state, persistence layer, browser authority or workflow branch. Return unresolved authority changes to their owner.

### Chapter 5 delegation within CR-READINESS

Run the three subagents in parallel in the shared checkout. Each owns only the listed files within the task scope. Test ownership applies to authorized changes only.

| Owner | Exclusive files | Handoff |
|---|---|---|
| Core subagent · A1, A3 | `contracts.ts`, `provider-contract.ts`, `stage-admission.ts`, `readiness-intent.test.ts` | Share the approved request kind, response constraints and admission signature with all consumers. |
| Requirements subagent · A2, A3 | `governance.ts`, `stage-prompt.ts`, `readiness-registration.test.ts` | Supply comparison results and correction feedback. Confirm the R2 and R3 inputs with the coordinator. |
| Transport and continuity subagent · A1, A3, A4 | `opencode-turn.ts`, `provider-invocation.ts`, `convert-work-items.ts`, `convert-work-items.test.ts` | Verify request identity and capture with the coordinator. Check historical readback independently of live transport. |
| Coordinator · A3, A4 | `stage.ts`, `stage-settlement.ts`, `authority.ts`, `registration.ts`, `proposal-publication.ts`, `workflow-browser-journey.test.ts`, `readiness-scope.test.ts`, `workflow-r3-signoff-return.test.ts`, `stage-readiness-repair.test.ts`, `stage-publication-recovery.test.ts` | Integrate admission and shared fixtures, check compiler-resolved dependencies, coordinate verification once and commit the combined change. |

## Expected production and test/validation surface

The task block below bounds the combined forecast. Use the A5 and A6 allocations for current work. Test changes require exact authorization under GW-DOC-AGENT-OPERATING-RULES. Preserve protected verification material under GW-DOC-CANONICAL-CONTRACTS §37.7.

## Required deletions/replacements

| Remove | Retain or reuse |
|---|---|
| Immediate termination on a correctable R3 material error | One separately captured correction under the same trigger, existing citation guards and whole-package admission |
| Repeated registration checks within the same admission | One comparison per snapshot, fresh checks across transaction boundaries |
| Blanket revalidation by stage rank or registration presence | Actual dependency changes, canonical publication order |
| R3 full-event wire array, closing-tag cleanup and instructions to echo bound identities | One chapter 6 encoding feeding the existing canonical event and package validators |
| Conflicting shipped R3 directives and blanket exclusion of correction after re-encoding | Current reviewer authority and the shared §25 decision |

## Completion evidence

Record the exact candidate, changes, check results, publication and reassessment observations. Report a missing clean baseline or an unavailable independent assessment as unverified. A green scripted check cannot establish that the reviewer recognized the original defect.

## Minimum-change forecast

Keep document validation separate from executable admission. Confine predecessor handling to offline tools. Limit installer changes to instruction adoption. Preserve consent, publication recovery, sign-off and UI behavior.

## Verification contract

Use the existing named checks below for the [behavioral examples](solution-design-addendum.md#behavioral-checks). These are planned assertions. Follow the repository's test authorization and execution limits.

| Step | Existing checks | Decisive observation |
|---|---|---|
| A1, A4 | R3-CONVERSION | Verify retained questions, answers, drafts and settled proposals. Preserve originals and event IDs. Check converted proposal, consent and receipt digests together. Reject either mismatched link before activation. Confirm current readback, no invented consent and an unchanged second pass. |
| A1 | R2-INTENT-TRACE, R3-PREREQUISITE-SCOPE | Change and Defect preserve current intent and exclusions. Reject stale sources, retired fields, task bindings on proposals and deviations on questions. Before waiting, refuse a blank or foreign task or a missing or empty PLAN for a task question. Accept genuine clarification, a separate decision and an eligible task question. |
| A1 | R3-DOCUMENT-REVIEW, R3-DELIVERY-BOUNDARY, R3-MIXED-SCOPE | Preserve the procedure, reject empty executable delivery and delegate only the requested separate output in a mixed request. Distinguish missing checks from results due later. |
| A2 | R3-REGISTRATION | Exercise all four combinations at R2 and R3, template and malformed ledgers, publishing and consuming rows. Reject collisions, missing downstream references and automatic replacements dropping or remapping a requested key. Leave unrelated and private rows untouched. Independently challenge omissions from both sources. |
| A3 | R3-SCOPE-CLEAR, R3-RP-CONSENT | Reject edits confined to another section of the cited owner, missing owners, unchanged replacements, revalidation as correction, stale consent and false CLEAR. Combine shared targets once. At fixed state vary chat wording. Block acceptance during a question, active turn or drift. A settled explanation preserves the eligible head. |
| A3 | R3-RP-PROPOSAL | Contrast an invalid batch with an eligible material failure. Return independent discrepancies together. Verify distinct IDs, confirmed lineage, durable preparation before transport, tool denial and separate diagnostics without rejected bodies. Admit only a complete replacement. Reject invalid sequences and replay after uncertain submission or restart. Prevent writes and obsolete acceptance on failure, cancellation or drift. Preserve ordinary conversational withdrawal. |
| A3 | R3-RP-SETTLEMENT | With identical document bytes vary only the dependency closure. Verify reuse, revalidation without a write and refusal when the dependent becomes invalid. Check preview against receipt. |
| A3–A4 | R3-REGISTRATION-RECOVERY, R3-RP-SETTLEMENT, R3-RP-RECOVERY | Interrupt after a document but before the manifest and separately after publication before settlement. Restart and retry. Preserve foreign bytes, issue one receipt and start one linked reassessment. |
| A4 | R3-RP-REVIEW | Fail reassessment after settlement. Retry only review. Preserve history, expose remaining findings and keep zero interactive without automatic advancement. |
| A5 | R3-RP-PROPOSAL, R3-PREREQUISITE-SCOPE, R3-SCOPE-CLEAR | Verify [response integrity](solution-design-addendum.md#behavioral-checks) at the external API and core boundaries. Check declared fields against emitted instructions. Exercise an explanation, a question, CLEAR, framing failure, forbidden identity and material correction. Prove permission restoration and distinct evidence for each permitted follow-up. |
| A5 | R3-REGISTRATION, R3-RP-SETTLEMENT, R3-RP-REVIEW | Compare literal document bytes, external and edited-source digests and the admitted proposal through preview, consent, settlement and fresh R3. Check historical feedback without re-rendering old requests. Preserve non-R3 behavior on the way to R3. |
| A6 | R3-CONVERSION | Compare fresh and upgraded shipped definitions and provenance. Repeat without a write. Preserve local skills, Project overrides, models and retained bindings. Reject ambiguous definitions, invalid digests and stale writes without partial adoption. |
| A6 | R3-PREREQUISITE-SCOPE, R3-RP-REVIEW | Inspect actual Change and Defect requests including skills, evidence and final projection. Check document-only and delegated scope, advisory headings and complete proposals. Verify same-Run binding after a settings change and current selection on independent reassessment. Compare signed and non-R3 selections with the baseline. |
| A6 | R3-RP-PROPOSAL, R3-REGISTRATION | Use unrelated keys. After a framing error return a valid registration-only proposal missing required rows and references. Verify one complete correction, ordered evidence and a shared deadline. Contrast a complete re-encoding requiring no correction. Stop on failed formatting, invalid correction, repeated or reversed kinds, inconsistent captures, drift, timeout or interruption. No partial event, write or replay. |

**After integration**, verify types, formatting, lint, build and dependency direction. For independent review use the same procedure with two different requests. Reviewing it must not demand execution permission. Requesting its execution must expose an empty task list or missing delegated output. For mixed work omit one requested output while leaving the other valid. Challenge a plausible but unsupported permission request, an ineffective gate and an unrelated edit in the same section. If the reviewer misses any of these, the simplification has not passed.

Use a separately authorized clean Readiness assessment on the exact installed candidate for the [AWB example](solution-design-addendum.md#awb-acceptance-example). Exclude prior steering and expected answers from reviewer input. Only after explicit acceptance check persisted documents, bindings and fresh reassessment. No upstream replay, infrastructure work or advancement.

## Canonical order-tasks block

```order-tasks
{
  "version": 1,
  "tasks": [{
    "id": "CR-READINESS",
    "objective": "Integrate current Readiness instructions and stopped upgrade adoption with document encoding, canonical admission and bounded recovery while preserving signed execution and history under CR4, CR5 and CR8.",
    "dependsOn": [],
    "scope": [
      "resources/agent-instructions.json", "resources/agent-skill-library.json", "src/installer/legacy-conversion.ts",
      "src/core/authority-selection.ts", "src/daemon/run-evidence.ts",
      "tests/external-opencode-api.ts",
      "scripts/convert-work-items.ts", "tests/convert-work-items.test.ts",
      "src/shell/opencode-turn.ts", "src/daemon/provider-invocation.ts",
      "src/daemon/authority.ts", "src/daemon/registration.ts", "src/daemon/proposal-publication.ts",
      "tests/stage-readiness-repair.test.ts", "tests/stage-publication-recovery.test.ts",
      "src/core/contracts.ts", "src/core/provider-contract.ts",
      "src/core/stage-admission.ts", "src/core/governance.ts",
      "src/daemon/stage-prompt.ts", "src/daemon/stage.ts", "src/daemon/stage-settlement.ts",
      "tests/readiness-intent.test.ts", "tests/readiness-scope.test.ts", "tests/readiness-registration.test.ts",
      "tests/workflow-browser-journey.test.ts", "tests/workflow-r3-signoff-return.test.ts"
    ],
    "exclusions": [],
    "changeSurface": [
      "resources/agent-instructions.json", "resources/agent-skill-library.json", "src/installer/legacy-conversion.ts",
      "src/core/authority-selection.ts", "src/daemon/run-evidence.ts",
      "tests/external-opencode-api.ts",
      "scripts/convert-work-items.ts", "tests/convert-work-items.test.ts",
      "src/shell/opencode-turn.ts", "src/daemon/provider-invocation.ts",
      "src/daemon/authority.ts", "src/daemon/registration.ts", "src/daemon/proposal-publication.ts",
      "tests/stage-readiness-repair.test.ts", "tests/stage-publication-recovery.test.ts",
      "src/core/contracts.ts", "src/core/provider-contract.ts",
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
      "GW-FR-080-CONFIGURATION-CONTINUITY", "GW-DOC-INSTALLATION-READINESS",
      "GW-DOC-SYSTEMS-GOVERNANCE-PYRAMID-V1", "GW-DOC-MINIMUM-CHANGE", "GW-DOC-AGENT-OPERATING-RULES",
      "GW-DOC-WORK-LIFECYCLE", "GW-DOC-LIFECYCLE-CONTEXT", "GW-DOC-SPECIFICATION-STANDARD",
      "GW-DOC-TECHNICAL-ARCHITECTURE", "GW-DOC-CANONICAL-CONTRACTS", "GW-DOC-VALIDATION-STANDARD",
      "GW-DOC-OPENCODE-INTEGRATION-V1", "GW-DOC-EXTERNAL-FACTS", "GW-DOC-WORKBENCH-UX",
      "GW-DOC-WORK-ITEM-DOCUMENT-SYSTEM", "GW-DOC-MARKDOWN-WORKBENCH",
      "GW-FR-068-LIVE-SAFE-MARKDOWN-PREVIEW", "GW-FR-221-READINESS-REVIEW-HIERARCHY",
      "GW-FR-242-DIALOGUE-REPLY-CONTEXT", "GW-FR-011-VERSIONED-AUTHORING-SCHEMAS"
    ],
    "concernIds": ["core", "daemon", "foundation", "shell", "verification"]
  }]
}
```
