<!-- Order template: change-plan-v2; authority: GW-DOC-LIFECYCLE-CONTEXT-V2, GW-DOC-CANONICAL-CONTRACTS-V2, GW-DOC-SPECIFICATION-STANDARD-V2, GW-DOC-LIFECYCLE-CONTEXT, GW-DOC-CANONICAL-CONTRACTS, GW-DOC-SPECIFICATION-STANDARD, GW-DOC-TECHNICAL-ARCHITECTURE, GW-DOC-VALIDATION-STANDARD, GW-DOC-AGENT-OPERATING-RULES, GW-DOC-MINIMUM-CHANGE -->
# Conversational Readiness implementation plan

**Unsigned candidate** · [Requirements](requirements.md) · [Design](solution-design.md) · Reviewed source baseline `a36c2622`

## Exact task units/dependencies/objectives

One execution task, **CR-DELIVERY**, delivers the current application and independently runnable converter together. Every execution Run starts at the approved baseline. Ordering five separate Runs would leave each without its predecessors' schema, publication or UI changes. The steps below share one candidate. The signed scope grants no access to convert actual installations.

| planTaskId | independent on Approval.baselineCommit | task-local refs/concern scope | ordering-only dependsOn + rationale | physical forecast + semantic owner/effect boundary | independent gateIds/validation + safe overlap |
|---|---|---|---|---|---|
| CR-DELIVERY | Yes, after the prerequisites below | See the single block below | None. One coherent format transition | Core admission, daemon publication, shell custody, Review and offline conversion | No concurrent pair. Each step consumes the preceding candidate. |

## Requirement/design traceability

| Step | Requirement | Implementation and exit evidence |
|---|---|---|
| 1. Current documents | CR6–7 | In the core catalog, templates and authority selectors implement the design's version selection and shared Markdown section boundaries. Update prompt, R2, DESIGN and PLAN checks together. Show the same section spans for admission and display and refusal of retired input. V2, V7. |
| 2. Revision and consent | CR2–4 | Change the strict event and command shapes, provider projection, feedback, stage admission, HTTP handling and client types together. Prove one displayed head, exact supersession, question binding and denial of stale acceptance. V3. |
| 3. Application and reassessment | CR4–5 | Extend the guarded writer, material resolver, receipt selection and Run admission. Exercise interruptions before and after settlement and verify the dependency closure and independent successor. V4–V6. |
| 4. Conversation and Review | CR1–5 | Route message bodies and previews through the common safe presentation. Use observed proposal identity for Findings and Accept findings. Keep one composer, prior attempts and explicit Advance. V1–V4, V6. |
| 5. External conversion | CR6–8 | Deliver the separate conversion entry point against the final validators. Reconcile source, lifecycle and retained state in a stopped copy, repeat conversion and demonstrate ordinary operation with the tool absent. V2, V7. |

## Module ownership/decomposition constraints and architecture-feedback checkpoints

Follow GW-DOC-TECHNICAL-ARCHITECTURE §§5–8, 14 and 30. Keep section parsing, revision and receipt decisions pure. Shell owns file and database effects. The daemon owns guards and transactions. The browser consumes admitted observations. Only the external tool interprets retired WorkItem formats. Check compiler-resolved dependency direction and semantic ownership for each changed boundary. A same-layer split follows GW-DOC-CANONICAL-CONTRACTS §37.7. Stop for a changed responsibility, contract or additional effect.

Before signing, verify §37.6 checkpoint support on the actual baseline. In the builder Run request signed `typecheck` after each of steps 1–4 before proceeding and after step 5. Include producer and consumer adaptations in the step that changes a type. Request `build` after the browser change and final integration. Inspect compiler-resolved imports and the actual diff at each boundary. Correct a failed checkpoint before continuing. Checkpoints give no final reviewer credit.

## Expected production and test/validation surface

The task block forecasts the physical paths. Core owns current schemas, template admission, proposal correlation and receipt selection. Stage commands, authority, history, startup and publication consume those owners. Use the existing shell publication and SQLite boundaries. The pure Markdown span function moves out of the UI to avoid a core-to-browser dependency. The converter is an external script excluded from ordinary entry points. Installer changes are limited to enforcing conversion readiness before activation.

The verification surface is the existing exact R3 selectors and V1–V7 of the design. Test files and gate definitions are outside this task's write scope. GW-DOC-AGENT-OPERATING-RULES governs test permission. Run no conversion against live project data as part of candidate verification.

## Required deletions/replacements

Remove runtime predecessor WorkItem readers, version-suffix dispatch, fieldless draft admission, historical patch fallback, single-target repair requests, rationale input, per-proposal reject controls in Readiness, verdict-heading guesses and prose rendered as code. Retain ordinary proposal decisions, governed Return, authority checks, exact source inspection, historical evidence and sign-off.

## Completion evidence

Supply the actual candidate diff against the approved baseline, mapping to steps, compiler-resolved dependencies, checkpoint results and signed reviewer proof events. Include exact before/after document identities, interruption and retry observations, one receipt and one successor, visible Markdown and conversation checks, and a conversion report matching every inventoried identity. Account for every variance and failed or unavailable check. Require independent semantic review under GW-DOC-VALIDATION-STANDARD.

## Minimum-change forecast

The necessary changes are the delivery schema pins, R3 assessment and set consent/intent/receipt payloads, replacement payload on the existing repair route, shared section interpretation and standalone conversion. Preserve existing state and event owners. No extra stage, per-finding records, new network endpoint, library, background service, test harness or general migration framework. No project configuration rewrite. Apply GW-DOC-MINIMUM-CHANGE before enlarging the forecast.

## Verification contract

**Pre-sign-off qualification remains open.** The block uses existing manifest gate identities as proposed bindings. The baseline R3 tests still assume predecessor inputs and single-document consent. The compiler includes tests. Before sign-off qualify the following exact proof obligations against the approved baseline. If the project supplies different selectors, update the signed targets and material references before approval. A selector name, typecheck or successful build cannot prove behavior. This document authorizes no test changes.

| Candidate gate under `pontivus-order.toml` | Required observable evidence to qualify the binding |
|---|---|
| `r3-rp-readiness-ui` | V1–V2. Both speakers, safe rendering, preserved code and the six actual descriptions in one reading area. |
| `r3-rp-input`, `r3-rp-proposal` | V3. Exact question binding and full replacement after chat. No finding-specific input, stale proposal or edit carried forward. Validate R3 structure and current schema admission. |
| `r3-rp-consent`, `r3-rp-settlement` | V4. One action, four displayed findings, shared and multiple targets, unchanged unrelated material and one durable set receipt. |
| `r3-rp-recovery` | V5 and V7. Distinguish interrupted publication from interrupted offline conversion. Prove no replay and current-only readback of the converted inventory. The existing recovery selector lacks conversion coverage. |
| `r3-rp-review`, `r3-rp-approval` | V6. Independent start once, interactive zero, preserved history, human-only advancement and exact downstream package. |

Reproduce the six omitted descriptions and raw operator/draft presentation, then compare the design's literal V1–V7 outcomes. Check old-input refusal, all four current findings applied exactly once, fresh review after interruption, unchanged explicit advancement and refusal of stale sign-off. Verify scope, formatting, lint, strict compilation, build and package separation. Gate the exact candidate under GW-DOC-CANONICAL-CONTRACTS §§13, 37–40. The V3 reviewer must cite current gate evidence for each binding and judge semantic sufficiency. Never substitute a checkpoint or later pass. No task may be signed with a missing, incompatible or insufficient proof.

## Canonical order-tasks block

```order-tasks
{
  "version": 1,
  "tasks": [{
    "id": "CR-DELIVERY",
    "objective": "Deliver CR1–CR8 in one candidate with complete displayed-set acceptance, independent reassessment, Markdown conversation and separate conversion of existing WorkItems.",
    "dependsOn": [],
    "scope": [
      "scripts/convert-work-items.ts", "src/installer.ts",
      "src/core/canonical.ts", "src/core/contracts.ts", "src/core/execution.ts",
      "src/core/governance.ts", "src/core/markdown-blocks.ts", "src/core/markdown-proposal.ts",
      "src/core/provider-contract.ts", "src/core/stage-admission.ts", "src/core/work-item-source.ts", "src/core/workflow-observation.ts",
      "src/daemon/approval-authority.ts", "src/daemon/authority.ts", "src/daemon/proposal-publication.ts",
      "src/daemon/run-history.ts", "src/daemon/runtime.ts", "src/daemon/server.ts", "src/daemon/stage.ts",
      "src/daemon/stage-currentness.ts", "src/daemon/stage-feedback.ts", "src/daemon/stage-prompt.ts",
      "src/daemon/stage-save.ts", "src/daemon/stage-settlement.ts", "src/daemon/work-item-source.ts",
      "src/shell/proposal-patch.ts", "src/shell/sqlite.ts", "src/shell/work-item-source.ts",
      "ui/src/ActivityWorkspace.tsx", "ui/src/DocumentChangeView.tsx", "ui/src/ReadinessWorkspace.tsx",
      "ui/src/WorkItemWorkspace.tsx", "ui/src/WorkItemContext.tsx", "ui/src/RunEventTimeline.tsx",
      "ui/src/http.ts", "ui/src/primitives/WorkbenchDialogue.tsx", "ui/src/run-event-presentation.ts",
      "ui/src/styles.css", "ui/src/useWorkItemObservation.ts", "ui/src/workbench-presentation.ts"
    ],
    "exclusions": [],
    "changeSurface": [
      "scripts/convert-work-items.ts", "src/installer.ts",
      "src/core/canonical.ts", "src/core/contracts.ts", "src/core/execution.ts",
      "src/core/governance.ts", "src/core/markdown-blocks.ts", "src/core/markdown-proposal.ts",
      "src/core/provider-contract.ts", "src/core/stage-admission.ts", "src/core/work-item-source.ts", "src/core/workflow-observation.ts",
      "src/daemon/approval-authority.ts", "src/daemon/authority.ts", "src/daemon/proposal-publication.ts",
      "src/daemon/run-history.ts", "src/daemon/runtime.ts", "src/daemon/server.ts", "src/daemon/stage.ts",
      "src/daemon/stage-currentness.ts", "src/daemon/stage-feedback.ts", "src/daemon/stage-prompt.ts",
      "src/daemon/stage-save.ts", "src/daemon/stage-settlement.ts", "src/daemon/work-item-source.ts",
      "src/shell/proposal-patch.ts", "src/shell/sqlite.ts", "src/shell/work-item-source.ts",
      "ui/src/ActivityWorkspace.tsx", "ui/src/DocumentChangeView.tsx", "ui/src/ReadinessWorkspace.tsx",
      "ui/src/WorkItemWorkspace.tsx", "ui/src/WorkItemContext.tsx", "ui/src/RunEventTimeline.tsx",
      "ui/src/http.ts", "ui/src/primitives/WorkbenchDialogue.tsx", "ui/src/run-event-presentation.ts",
      "ui/src/styles.css", "ui/src/useWorkItemObservation.ts", "ui/src/workbench-presentation.ts"
    ],
    "acceptanceRefs": [
      "GW-FR-068-LIVE-SAFE-MARKDOWN-PREVIEW", "GW-FR-221-READINESS-REVIEW-HIERARCHY",
      "GW-FR-242-DIALOGUE-REPLY-CONTEXT", "GW-FR-207-PROPOSAL-AUTHORITY-BOUNDARY",
      "GW-FR-001-GOVERNED-LIFECYCLE", "GW-FR-098-READINESS-AUTHORITY-TOPOLOGY-REVIEW",
      "GW-FR-011-VERSIONED-AUTHORING-SCHEMAS", "GW-FR-082-REPOSITORY-AND-DOCUMENT-CONTINUITY"
    ],
    "gateIds": ["dependency-lock","typecheck","build","r3-rp-input","r3-rp-proposal","r3-rp-consent","r3-rp-settlement","r3-rp-recovery","r3-rp-review","r3-rp-approval","r3-rp-readiness-ui"],
    "operationIds": [],
    "criterionProofs": [
      {"acceptanceRef":"GW-FR-068-LIVE-SAFE-MARKDOWN-PREVIEW","targets":[{"kind":"GATE","id":"r3-rp-readiness-ui"}]},
      {"acceptanceRef":"GW-FR-221-READINESS-REVIEW-HIERARCHY","targets":[{"kind":"GATE","id":"r3-rp-readiness-ui"},{"kind":"GATE","id":"r3-rp-review"}]},
      {"acceptanceRef":"GW-FR-242-DIALOGUE-REPLY-CONTEXT","targets":[{"kind":"GATE","id":"r3-rp-input"},{"kind":"GATE","id":"r3-rp-proposal"}]},
      {"acceptanceRef":"GW-FR-207-PROPOSAL-AUTHORITY-BOUNDARY","targets":[{"kind":"GATE","id":"r3-rp-consent"},{"kind":"GATE","id":"r3-rp-settlement"},{"kind":"GATE","id":"r3-rp-recovery"}]},
      {"acceptanceRef":"GW-FR-001-GOVERNED-LIFECYCLE","targets":[{"kind":"GATE","id":"r3-rp-review"},{"kind":"GATE","id":"r3-rp-approval"}]},
      {"acceptanceRef":"GW-FR-098-READINESS-AUTHORITY-TOPOLOGY-REVIEW","targets":[{"kind":"GATE","id":"r3-rp-proposal"},{"kind":"GATE","id":"r3-rp-review"}]},
      {"acceptanceRef":"GW-FR-011-VERSIONED-AUTHORING-SCHEMAS","targets":[{"kind":"GATE","id":"typecheck"},{"kind":"GATE","id":"r3-rp-proposal"}]},
      {"acceptanceRef":"GW-FR-082-REPOSITORY-AND-DOCUMENT-CONTINUITY","targets":[{"kind":"GATE","id":"r3-rp-recovery"},{"kind":"GATE","id":"r3-rp-readiness-ui"}]}
    ],
    "authorityRefs": [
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
