<!-- Order template: change-plan-v2; authority: GW-DOC-LIFECYCLE-CONTEXT-V2, GW-DOC-CANONICAL-CONTRACTS-V2, GW-DOC-SPECIFICATION-STANDARD-V2, GW-DOC-LIFECYCLE-CONTEXT, GW-DOC-CANONICAL-CONTRACTS, GW-DOC-SPECIFICATION-STANDARD, GW-DOC-TECHNICAL-ARCHITECTURE, GW-DOC-VALIDATION-STANDARD, GW-DOC-AGENT-OPERATING-RULES, GW-DOC-MINIMUM-CHANGE -->
# Conversational Readiness implementation plan

**Unsigned. Implementation hold pending verification qualification.** [Request](work-request.md) · [Research](research.md) · [Requirements](requirements.md) · [Design](solution-design.md) · Audited baseline `cba770ba`

## Exact task units/dependencies/objectives

**CR-DELIVERY** is one execution task with five ordered implementation steps. Each produces inputs used by the next step in the same candidate. Separate Runs would all start from the approved baseline and could not inherit one another's changes. No intermediate build is a deployable upgrade. Do not use temporary compatibility branches to make an intermediate step pass. This task grants no access to convert actual installations.

| planTaskId | independent on Approval.baselineCommit | task-local refs/concern scope | ordering-only dependsOn + rationale | physical forecast + semantic owner/effect boundary | independent gateIds/validation + safe overlap |
|---|---|---|---|---|---|
| CR-DELIVERY | Yes, after the prerequisites below | See the single block below | None. One coherent format transition | Core admission, daemon publication, shell custody, Review and offline conversion | One candidate. Overlap only disjoint assignments within a step. |

The integration coordinator is the lead implementer. After qualification and approval, the lead pins the approved baseline, resolves the signed scope, implements the shared contracts and delegates UI and conversion to two specialist sub-agents. These are working arrangements within the builder task. They add no Order roles, Runs or delegation machinery. Under GW-DOC-AGENT-OPERATING-RULES the lead alone handles Git integration and authorized delivery in the shared checkout.

## Requirement/design traceability

The Work request supplies P2 intent. The CR identifiers below refer to the P3 acceptance criteria in [Requirements](requirements.md#acceptance-criteria). Follow [Design](solution-design.md#canonical-owneraffected-boundaries) for P4 boundaries and P5 decisions, GW-DOC-CANONICAL-CONTRACTS for P6 and the single P7 block for execution scope. The design's V1–V7 are behavioral examples, distinct from the validation standard's phases.

| Step and lead | P3 criteria and acceptance owners | Integration output | Design proof |
|---|---|---|---|
| 1 · Coordinator | CR6, CR7 · GW-FR-098-READINESS-AUTHORITY-TOPOLOGY-REVIEW, GW-FR-011-VERSIONED-AUTHORING-SCHEMAS | One current catalog, one section interpretation | V2, V7 |
| 2 · Coordinator | CR2–4 · GW-FR-221-READINESS-REVIEW-HIERARCHY, GW-FR-242-DIALOGUE-REPLY-CONTEXT, GW-FR-207-PROPOSAL-AUTHORITY-BOUNDARY | One complete revision with exact edits | V2–V3 |
| 3 · Coordinator | CR4–5 · GW-FR-207-PROPOSAL-AUTHORITY-BOUNDARY, GW-FR-001-GOVERNED-LIFECYCLE | One settled set and one independent successor | V4–V6 |
| 4 · Specialist A | CR1–5 · GW-FR-068-LIVE-SAFE-MARKDOWN-PREVIEW and the step 2–3 owners | One Review surface using the admitted revision | V1–V4, V6 |
| 5 · Specialist B | CR6–8 · step 1 owners and GW-FR-082-REPOSITORY-AND-DOCUMENT-CONTINUITY | Converted current material admitted without the converter | V2, V7 |

### 1. Integrate the current schema across every reader

- Change `contracts.ts` and `work-item-source.ts` together. Use catalog membership to resolve kind, stage and template in discovery, SQLite readback, provider context, authority selection and PLAN admission. Preserve current Investigation and Audit semantics. Remove productive predecessor branches and delivery checks based on a version suffix.
- Move the existing pure top-level Markdown span calculation from `DocumentChangeView.tsx` to `core/markdown-blocks.ts`. Both template validation and display use this result. Do not import React or a UI module into core. Keep document source unchanged.
- **Exit:** carry a current source from discovery through R2 ownership validation, DESIGN context, PLAN non-vacuity and R3 section admission. A fenced heading is inert. A missing or duplicate section fails. Retired input is refused before mutation. Pass the ordered section spans and current tuples to step 2.

### 2. Integrate conversation, revision and consent identity

- Extend the existing R3 proposal in `contracts.ts`. In `stage.ts` capture the admitted lineage, current head and exact upstream tuples once. Feed them to `stage-prompt.ts`, normal and format-repair projection in `provider-contract.ts`, and pure batch admission in `stage-admission.ts`. Recheck the head before persistence. `stage-feedback.ts` reconstructs causal input from the same events.
- Remove the finding-specific input trigger in `canonical.ts` and its consumers. An explanation keeps the head. A question suspends acceptance. A revision replaces the whole head and all edits. Separate explicit zero from a missing response. Never infer coverage or consent from chat wording.
- **Exit:** trace five findings to six to four. Confirm removed effects disappear even on a shared document, a superseded digest refuses and a precise answer cannot satisfy a different question. The sole handoff is the persisted proposal, current sequence and reviewed digest. No draft store or per-finding state.

### 3. Integrate publication, recovery and independent reassessment

- Carry step 2 identity through `server.ts` to guarded `submitReadinessRepair`. Extend the existing `DraftHeadInput` with observed decisions. Build it consistently in `run-history.ts`, stage currentness, cancellation, Save, runtime and browser observation. Use the same core head and closure decision during approval and restart. Missing observations never mean no pending effect.
- In `runtime.ts` resolve the producer across the linked history. Check overlap for every nested path, including while an intent is durable but no process holds it. Claim the ordered paths once with `withRepositoryMutation`. Check current bases and combined dependencies before consent. Live publication and `reconcilePendingArtifactProposals` call the same unlocked writer. Preserve ordinary single-document adoption for its existing purpose only.
- Apply §11.2 in `proposal-publication.ts`, `authority.ts` and the SQLite transaction owner. Read back every member, recheck unchanged dependents and persist all outputs before dependency edges. The receipt closes the intent. All observers must agree even when the producer and accepting Run differ. No synthetic adoption of the R3 file.
- Reuse the coordinator's existing startup reconciliation and ready-root tick. Extend `recoverStageContinuation` in `stage.ts` before ordinary wake selection. Use the §11.2 receipt check in every start ingress and the same Run insertion transaction. Keep `coordinator.ts` as the caller. No reverse import, second scheduler or browser-triggered review.
- **Exit:** interrupt before consent, after one file, after receipt and after Run insertion. Verify no effects before consent, no competing path mutation, one settlement and one receipt-linked start. A foreign edit stops recovery. Repeated calls return the same result. Supply authoritative observations to step 4.

### 4. Integrate one conversation and one Review

- `WorkbenchDialogueMessage` renders both speakers from original strings. Update its consumers together. Reuse the safe renderer for drafts and step 1 section spans for findings. Remove the independent heading scan and raw prose containers. Preserve literal source and explicit change inspection.
- In `useWorkItemObservation.ts` and `WorkItemWorkspace.tsx` join the Run, decision sequence and supersession head before rendering. Use existing exact artifact reads by member ArtifactRef for bases and the same proposal's content for previews. Bind all observations to the selected head. Never reuse the outer R3 file as an upstream base. Drop stale responses.
- `ReadinessWorkspace.tsx` submits one whole-revision command through `http.ts`. Retire request, rationale and rejection controls there. The existing Advance command stays separate. Preserve earlier attempts and unsent text on refresh and successor selection.
- **Exit:** demonstrate both senders, drafts and six readable descriptions, inspect every target, accept the revision once, observe the independent review and send another message at zero. Advance alone progresses. No client-side recovery or second composer.

### 5. Integrate offline conversion and cutover

- The separate `scripts/convert-work-items.ts` entry point consumes step 1 validators and the current observation and evidence contracts from steps 2–4. Apply [the conversion sequence](solution-design.md#external-conversion-of-existing-workitems) and §32. The tool alone reads predecessor WorkItem formats. The installer checks current readiness without invoking or importing the tool.
- Move retained proposal interpretation out of `core/markdown-proposal.ts` and historical Git scratch application out of `shell/proposal-patch.ts` into converter-only code. Keep `readProposalBase`, current content proof, staging custody and the unrelated `patchPaths` dependency of candidate verification intact. Use the existing release archive's tracked script distribution. Verify compiler-resolved application imports cannot reach the tool and old installation layout relocation accepts already converted content.
- **Exit:** compare the preview and resulting inventory by identity in an isolated installation. Check archived and completed items, the AWB layout, original evidence, interrupted conversion, repeated conversion and foreign changes. Remove the tool from the application environment. Verify discovery, historical inspection, chat, acceptance and advancement on current material. Never use live WorkItems as verification fixtures.

## Module ownership/decomposition constraints and architecture-feedback checkpoints

Follow GW-DOC-TECHNICAL-ARCHITECTURE §§5–8, 14 and 30. Keep section parsing, revision and receipt decisions pure. Shell owns file and database effects. The daemon owns guards and transactions. The browser consumes admitted observations. Only the external tool interprets retired WorkItem formats. Check compiler-resolved dependency direction and semantic ownership for each changed boundary. A same-layer split follows GW-DOC-CANONICAL-CONTRACTS §37.7. Stop for a changed responsibility, contract or additional effect.

Before sign-off verify §37.6 on the actual execution baseline. At each step update strict producers and all affected consumers together. A breaking signature moves its necessary consumer adaptation into that same step. Later steps consume the new contract exclusively. No parallel decoder or permissive union may bridge checkpoints.

The lead releases each interface to its consumers once stable. Pause affected work on an unexpected dependency, scope conflict or missing decision. Return the precise conflict to the lead for resolution at the owning layer. Transfer custody only after the previous writer stops and the lead checks the pending diff.

At the end of each of the five steps pause writes. The lead checks the combined diff, compiler-resolved dependencies and exit conditions, then requests `typecheck` through the builder. After steps 4 and 5 request `build` on the resumed turn. Use GW-DOC-CANONICAL-CONTRACTS §37.6 for each request. Resolve failures before releasing the next step. Complete end-to-end observations when both sides exist.

## Expected production and test/validation surface

### Exclusive write assignments

Apply each row only to paths listed in the task block. Read required authorities and relevant dependencies across boundaries. Each writer edits only the paths granted for the active step.

| Writer | Forecast paths | Inputs and handoff |
|---|---|---|
| Coordinator | Listed paths under `src/core/`, `src/daemon/` and `src/shell/` | Extract the pure span calculation from the existing UI source. Supply the new import and strict signatures to A in steps 1–3. In step 5 remove historical readers and patch fallback in coordination with B, retaining the current writer. |
| Specialist A · Markdown and Review | Listed paths under `ui/src/` | Replace the old span calculation with the shared import in step 1. Adapt affected consumers as contracts change through step 3. Complete step 4 against the admitted head, member bases and receipt observations. |
| Specialist B · Offline conversion | `scripts/convert-work-items.ts` and `src/installer.ts` | During step 4 inspect the predecessor readers and current validators read-only. In step 5 isolate predecessor handling in the tool and limit the installer to checking conversion readiness. Return the inventory mapping and evidence of separation. |

The verification surface is the existing exact R3 selectors and V1–V7 of the design. Test files and gate definitions are outside this task's write scope. GW-DOC-AGENT-OPERATING-RULES governs test permission. Run no conversion against live project data as part of candidate verification.

## Required deletions/replacements

Remove runtime predecessor WorkItem readers, version-suffix dispatch, fieldless draft admission, historical patch fallback, single-target repair requests, rationale input, per-proposal reject controls in Readiness, verdict-heading guesses and prose rendered as code. Retain ordinary proposal decisions, governed Return, authority checks, exact source inspection, historical evidence and sign-off.

## Completion evidence

Each specialist returns changed paths, interfaces consumed, exit observations, unresolved issues and confirmation that writes have stopped. The lead checks these against the shared diff and records integrated results once. The independent reviewer evaluates the exact candidate and reports findings without editing it.

Supply the actual candidate diff against the approved baseline, mapping to steps, compiler-resolved dependencies, checkpoint results and signed reviewer proof events. Include exact before/after document identities, interruption and retry observations, one receipt and one successor, visible Markdown and conversation checks, and a conversion report matching every inventoried identity. Account for every variance and failed or unavailable check. Require independent semantic review under GW-DOC-VALIDATION-STANDARD.

## Minimum-change forecast

Reuse the lead's integration map. Give each specialist the baseline, assigned steps and criteria, authority references, exact write grant, relevant interface locations, exclusions and expected handoff. Send only changes to those inputs on follow-up. Avoid copying conversation history, full source files or routine logs into assignments.

The necessary changes are the delivery pins, R3 assessment and consent/intent/receipt payloads, a receipt reference on the independent start, replacement payload on the existing repair route, shared Markdown section interpretation and standalone conversion. The receipt link prevents duplicate starts without inheriting conversation. Reuse the existing transaction, observation, tick and installer boundaries. No extra stage, per-finding records, new endpoint, library, background service, test harness, project configuration rewrite or general migration framework. Apply GW-DOC-MINIMUM-CHANGE before enlarging the forecast.

## Verification contract

**Pre-sign-off qualification remains open.** The block is an unsigned forecast. Its selectors resolve, but several currently require retired behavior. They cannot serve as proof of this change. Before signing, align the separately authorized verification inputs and update the manifest and block together against the resulting baseline. Bind a qualified offline conversion gate to CR7 and CR8. Remove any selector that has no relevant current proposition from the proposed bindings. Never keep an obsolete production branch, weaken the compiler or skip a required check for a historical test.

The lead coordinates verification once per integrated boundary. Specialists report observations without launching duplicate checks. For separately authorized targeted checks, use input and proposal at step 2, consent through approval at step 3, Review UI at step 4 and conversion at step 5. On failure send the exact diagnostic to the responsible writer, inspect the correction and repeat the affected check. Keep all mandatory checkpoints and final gates. Under GW-DOC-CANONICAL-CONTRACTS §40 cite one current reviewer event per distinct shared proof target. Earlier checkpoint results cannot supply final proof.

| Candidate gate under `pontivus-order.toml` | Required observable evidence to qualify the binding |
|---|---|
| `r3-rp-readiness-ui` | V1–V2. Both speakers, safe rendering, preserved code and the six actual descriptions in one reading area. |
| `r3-rp-input`, `r3-rp-proposal` | V3. Exact question binding and full replacement after chat. No finding-specific input, stale proposal or edit carried forward. Validate R3 structure and current schema admission. |
| `r3-rp-consent`, `r3-rp-settlement` | V4. One action, four displayed findings, shared and multiple targets, unchanged unrelated material and one durable set receipt. |
| `r3-rp-recovery` | V5 only. Interrupt publication at a target boundary, retain custody, resume the identical intent and refuse foreign bytes. |
| `r3-rp-review`, `r3-rp-approval` | V6. Independent start once, interactive zero, preserved history, human-only advancement and exact downstream package. |
| Offline conversion — missing gate | V7. Prove complete inventory conversion, preservation and interruption recovery without the tool in the application. Neither the current recovery selector nor the browser selector exercises this boundary. |

### Baseline findings before implementation

- **Integration paths.** Compiler resolution connects `coordinator.ts` to `stage.ts`, then through `stage-settlement.ts` and `proposal-publication.ts` to `shell/proposal-patch.ts`. Publication, `run-control.ts`, `runtime.ts` and `WorkItemWorkspace.tsx` already consume `core/stage-admission.ts`. Verify those consumers agree on the same linked proposal and receipt after the change. Keep the existing coordinator call and the shell writer.
- **Contract cutover.** The current TypeScript configuration includes tests. `tests/stage-command-input.test.ts` passes a retired delivery pin to creation. `tests/stage-readiness-repair.test.ts` and `tests/workflow-r3-repair-review.test.ts` require finding-bound requests and rationale consent. `tests/stage-publication-recovery.test.ts` and `tests/workflow-r3-signoff-return.test.ts` consume the old single-target fixture. Qualify the current assertions under GW-DOC-VALIDATION-STANDARD §6.1 before using the block. Check every affected typed caller, including those outside the gate selectors. Keep predecessor examples only as inputs to conversion or refusal checks.
- **Checkpoint feasibility.** Confirm the signed builder can request a gate, the coordinator validates the candidate scope and runs it, and the builder resumes in the same session. Baseline source locations are `core/provider-contract.ts`, `core/execution.ts`, `daemon/execution-turn.ts` and `daemon/validation.ts`. Source inspection alone cannot establish a runtime pass.
- **Approval.** Re-resolve exact gate material and the task block after qualification. Require the normal independent Readiness assessment and human sign-off. A parsed candidate or a green baseline build alone cannot authorize execution.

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
      "src/daemon/run-control.ts", "src/daemon/run-history.ts", "src/daemon/runtime.ts", "src/daemon/server.ts", "src/daemon/stage.ts",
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
      "src/daemon/run-control.ts", "src/daemon/run-history.ts", "src/daemon/runtime.ts", "src/daemon/server.ts", "src/daemon/stage.ts",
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
