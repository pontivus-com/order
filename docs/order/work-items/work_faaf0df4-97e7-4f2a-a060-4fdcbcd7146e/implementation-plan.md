<!-- Order template: change-plan-v2; authority: GW-DOC-LIFECYCLE-CONTEXT-V2, GW-DOC-CANONICAL-CONTRACTS-V2, GW-DOC-SPECIFICATION-STANDARD-V2, GW-DOC-LIFECYCLE-CONTEXT, GW-DOC-CANONICAL-CONTRACTS, GW-DOC-SPECIFICATION-STANDARD, GW-DOC-TECHNICAL-ARCHITECTURE, GW-DOC-VALIDATION-STANDARD, GW-DOC-AGENT-OPERATING-RULES, GW-DOC-MINIMUM-CHANGE -->
# Conversational Readiness implementation plan

**Unsigned** · [Request](work-request.md) · [Requirements](requirements.md) · [Design](solution-design.md) · [Addendum](solution-design-addendum.md#6-readiness-response-encoding)

## Exact task units/dependencies/objectives

### Readiness refactoring

Keep one conversation, one set of findings and one acceptance action. Reuse existing validation, publication and independent reassessment in R3.

| planTaskId | Independent on Approval.baselineCommit | Task-local authority | Dependencies | Change and owner | Verification and overlap |
|---|---|---|---|---|---|
| CR-READINESS | Yes | CR4, CR5, CR8 | None | Coordinator integrates A5 and A6 together | [Behavioral checks](#verification-contract) |

[Chapter 5](solution-design-addendum.md#5-deterministic-readiness-refactoring) covers existing behavior (A1–A4). Only A5 and A6 require changes. Apply GW-DOC-CANONICAL-CONTRACTS §§11.2, 21, 25–26, 34.6 and 35.12 and GW-DOC-OPENCODE-INTEGRATION-V1 §§6–9.

### A5 — Integrate the Readiness response

Implement [chapter 6](solution-design-addendum.md#6-readiness-response-encoding) through the existing provider path.

- **Core subagent** uses `src/core/provider-contract.ts` and shared schemas in `src/core/contracts.ts` to derive the R3 header, allowed fields and canonical events from one projection.
- **Coordinator** captures inputs once in `src/daemon/stage.ts` and uses them in `src/daemon/stage-prompt.ts`. Remove conflicting output directions and preserve the original correction obligations.
- **Transport subagent** renders and decodes the request-specific framing in `src/shell/opencode-turn.ts`, hashes exact bytes and verifies the same requests in `src/daemon/provider-invocation.ts`.

### A6 — Align Readiness instructions, upgrade and recovery

The same owners implement [chapter 7](solution-design-addendum.md#7-effective-readiness-review) in parallel on their own files.

- **Core subagent** selects current R3 instructions in `src/core/authority-selection.ts` for installation and review. Preserve signed V4 selection and other stages. In `src/core/stage-admission.ts` decide the permitted next request from validation results and prior request kinds.
- **Continuity subagent** aligns the R3 prompt and planning skill in `resources/agent-instructions.json` with S12 and §11.2. Update the reviewed text and SHA-256 in `resources/agent-skill-library.json`, preserving attribution, license, notices and other roles. Extend `convertAgentInstructionsForAdoption` in `src/installer/legacy-conversion.ts` for both prior definitions using the existing expected-SHA write.
- **Coordinator** separates current instructions from pinned evidence in `src/daemon/authority.ts` and `src/daemon/run-evidence.ts`. Reuse effective method selection and rendering. In `stage.ts` replace the format-repair veto with the core decision and check freshness before correction.
- **Transport subagent** uses that decision for guarded capture and `readConfirmedProviderTurnEvidence`. Verify request order and the compared proposal digest. Keep one session and deadline, deny tools on follow-ups and restore permissions afterward.

## Requirement/design traceability

| Gap | Requirement | Owner and step |
|---|---|---|
| G1–G5 · existing behavior | CR4, CR5 · [requirements ledger](requirements.md#functional-authority-disposition-ledger) | Preserve scope, registration, complete corrections and independent review. |
| G6 · response integrity | CR4, CR5, CR8 · GW-FR-207-PROPOSAL-AUTHORITY-BOUNDARY and GW-FR-082-REPOSITORY-AND-DOCUMENT-CONTINUITY | A5 · one R3 projection, exact request evidence and canonical admission |
| G7 · Effective review | CR4, CR5, CR8 · GW-FR-207-PROPOSAL-AUTHORITY-BOUNDARY and GW-FR-098-READINESS-AUTHORITY-TOPOLOGY-REVIEW under GW-FR-080-CONFIGURATION-CONTINUITY | A6 · current instructions, stopped adoption and ordered recovery |

## Module ownership/decomposition constraints and architecture-feedback checkpoints

Use the [existing boundaries](solution-design-addendum.md#technical-requirementsarchitecture). Keep decisions pure, reads and sequencing in the daemon and physical effects behind existing shell operations. No new state, persistence layer, browser authority or workflow branch. Return unresolved authority changes to their owner.

## Expected production and test/validation surface

The task block lists the 13 production paths. Under GW-DOC-CANONICAL-CONTRACTS §37.7, update protected fixtures before signing and keep them read-only during execution. Test authorization follows GW-DOC-AGENT-OPERATING-RULES.

- In `tests/external-opencode-api.ts` pass literal replies unchanged. Preserve JSON serialization for other replies. Update R3 samples in `tests/workflow-browser-journey.test.ts` and the correction interceptor in `tests/stage-readiness-repair.test.ts` to use the actual request IDs.
- Adapt affected replies in `tests/readiness-scope.test.ts`, `tests/readiness-registration.test.ts` and `tests/workflow-r3-signoff-return.test.ts`. Keep the existing assertions. Use independent examples at the external API.

## Required deletions/replacements

Remove the R3 full-event array decoder, tag cleanup, echoed identities, conflicting instructions and blanket veto after formatting. Reuse canonical validation and the §25 recovery decision.

## Completion evidence

Report the candidate and observed results. Distinguish scripted checks from the live review.

## Minimum-change forecast

Keep the existing workflow, storage, approval, publication and UI. Confine predecessor handling to the stopped installer.

## Verification contract

The task block binds each check to its criterion under GW-DOC-CANONICAL-CONTRACTS §40.

| Check and file under `tests/` | Criterion | Required behavior |
|---|---|---|
| R3-RESPONSE-ENCODING · `readiness-response-encoding.test.ts` | GW-FR-207-PROPOSAL-AUTHORITY-BOUNDARY | Compare literal replies to exact events and document bytes using [design check 5](solution-design-addendum.md#behavioral-checks). Distinguish broken framing from forbidden content. |
| R3-INSTRUCTION-ADOPTION · `readiness-instruction-adoption.test.ts` | GW-FR-080-CONFIGURATION-CONTINUITY | Fresh and upgraded defaults match, including provenance. Preserve overrides, local skills, models and bound Runs. Repeat without writing. Reject ambiguous, corrupt or stale inputs without partial adoption. |
| R3-EFFECTIVE-INSTRUCTIONS · `readiness-effective-instructions.test.ts` | GW-FR-098-READINESS-AUTHORITY-TOPOLOGY-REVIEW | Inspect actual Change and Defect requests including skills, evidence and output rules. Verify document and delegated scope, advisory headings and complete proposals. Settings changes affect fresh reassessment only. Preserve signed and non-R3 behavior. |
| R3-REPAIR-SEQUENCE · `readiness-repair-sequence.test.ts` | GW-FR-207-PROPOSAL-AUTHORITY-BOUNDARY | After re-encoding, a complete reply needs no correction. Missing rows and references require one replacement. Verify ordered evidence, distinct IDs, tool denial, restored permissions and one deadline. Reject failed, repeated, reversed, stale or interrupted requests and altered evidence without partial publication or replay. |

Use R3-REGISTRATION, R3-RP-SETTLEMENT and R3-RP-REVIEW to follow the admitted bytes and digests through acceptance, publication and fresh review.

The coordinator checks types, formatting, lint, build and compiler-resolved dependency direction on the integrated change.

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
      "src/shell/opencode-turn.ts", "src/daemon/provider-invocation.ts",
      "src/daemon/authority.ts", "src/daemon/stage-prompt.ts", "src/daemon/stage.ts",
      "src/core/contracts.ts", "src/core/provider-contract.ts", "src/core/stage-admission.ts"
    ],
    "exclusions": [],
    "changeSurface": [
      "resources/agent-instructions.json", "resources/agent-skill-library.json", "src/installer/legacy-conversion.ts",
      "src/core/authority-selection.ts", "src/daemon/run-evidence.ts",
      "src/shell/opencode-turn.ts", "src/daemon/provider-invocation.ts",
      "src/daemon/authority.ts", "src/daemon/stage-prompt.ts", "src/daemon/stage.ts",
      "src/core/contracts.ts", "src/core/provider-contract.ts", "src/core/stage-admission.ts"
    ],
    "acceptanceRefs": [
      "GW-FR-080-CONFIGURATION-CONTINUITY",
      "GW-FR-082-REPOSITORY-AND-DOCUMENT-CONTINUITY",
      "GW-FR-096-LIFECYCLE-AUTHORITY-DISPOSITION", "GW-FR-098-READINESS-AUTHORITY-TOPOLOGY-REVIEW",
      "GW-FR-207-PROPOSAL-AUTHORITY-BOUNDARY", "GW-FR-001-GOVERNED-LIFECYCLE"
    ],
    "gateIds": [
      "r3-response-encoding", "r3-instruction-adoption", "r3-effective-instructions", "r3-repair-sequence",
      "dependency-lock", "typecheck", "build", "r3-conversion",
      "r2-intent-trace", "r3-prerequisite-scope", "r3-scope-clear",
      "r3-document-review", "r3-delivery-boundary", "r3-mixed-scope",
      "r3-registration", "r3-registration-recovery",
      "r3-rp-proposal", "r3-rp-consent", "r3-rp-settlement", "r3-rp-recovery", "r3-rp-review"
    ],
    "operationIds": [],
    "criterionProofs": [
      {"acceptanceRef":"GW-FR-080-CONFIGURATION-CONTINUITY","targets":[{"kind":"GATE","id":"r3-instruction-adoption"}]},
      {"acceptanceRef":"GW-FR-082-REPOSITORY-AND-DOCUMENT-CONTINUITY","targets":[{"kind":"GATE","id":"r3-conversion"}]},
      {"acceptanceRef":"GW-FR-096-LIFECYCLE-AUTHORITY-DISPOSITION","targets":[{"kind":"GATE","id":"r3-registration"},{"kind":"GATE","id":"r3-registration-recovery"}]},
      {"acceptanceRef":"GW-FR-098-READINESS-AUTHORITY-TOPOLOGY-REVIEW","targets":[{"kind":"GATE","id":"r3-effective-instructions"},{"kind":"GATE","id":"r2-intent-trace"},{"kind":"GATE","id":"r3-prerequisite-scope"},{"kind":"GATE","id":"r3-scope-clear"},{"kind":"GATE","id":"r3-document-review"},{"kind":"GATE","id":"r3-delivery-boundary"},{"kind":"GATE","id":"r3-mixed-scope"}]},
      {"acceptanceRef":"GW-FR-207-PROPOSAL-AUTHORITY-BOUNDARY","targets":[{"kind":"GATE","id":"r3-response-encoding"},{"kind":"GATE","id":"r3-repair-sequence"},{"kind":"GATE","id":"r3-rp-proposal"},{"kind":"GATE","id":"r3-rp-consent"},{"kind":"GATE","id":"r3-rp-settlement"},{"kind":"GATE","id":"r3-rp-recovery"}]},
      {"acceptanceRef":"GW-FR-001-GOVERNED-LIFECYCLE","targets":[{"kind":"GATE","id":"r3-rp-review"}]}
    ],
    "authorityRefs": [
      "GW-DOC-INSTALLATION-READINESS",
      "GW-DOC-SYSTEMS-GOVERNANCE-PYRAMID-V1", "GW-DOC-MINIMUM-CHANGE", "GW-DOC-AGENT-OPERATING-RULES",
      "GW-DOC-WORK-LIFECYCLE", "GW-DOC-LIFECYCLE-CONTEXT", "GW-DOC-SPECIFICATION-STANDARD",
      "GW-DOC-TECHNICAL-ARCHITECTURE", "GW-DOC-CANONICAL-CONTRACTS", "GW-DOC-VALIDATION-STANDARD",
      "GW-DOC-OPENCODE-INTEGRATION-V1", "GW-DOC-EXTERNAL-FACTS", "GW-DOC-WORKBENCH-UX",
      "GW-DOC-WORK-ITEM-DOCUMENT-SYSTEM", "GW-DOC-MARKDOWN-WORKBENCH",
      "GW-FR-068-LIVE-SAFE-MARKDOWN-PREVIEW", "GW-FR-221-READINESS-REVIEW-HIERARCHY",
      "GW-FR-242-DIALOGUE-REPLY-CONTEXT", "GW-FR-011-VERSIONED-AUTHORING-SCHEMAS"
    ],
    "concernIds": ["core", "daemon", "foundation", "shell"]
  }]
}
```
