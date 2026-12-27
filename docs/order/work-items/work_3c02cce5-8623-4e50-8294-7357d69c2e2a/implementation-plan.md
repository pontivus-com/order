<!-- Order template: defect-plan-v2; authority: GW-DOC-LIFECYCLE-CONTEXT-V2, GW-DOC-CANONICAL-CONTRACTS-V2, GW-DOC-SPECIFICATION-STANDARD-V2 -->
# Implementation plan — R3 Readiness repair and Approval closure

**Status:** P7 criterion-proof bindings and exact single-test gates declared, but **NOT APPROVED / NOT VERIFIED**: eight named repair tests are proposed, not yet authored, and test-edit permission, independent V4 review and bounded execution evidence are absent. No code or test edit is authorized by this document.
**Authority:** solution-design.md is the WorkItem DESIGN; requirements.md its functional dispositions; GW-DOC-CANONICAL-CONTRACTS §§6, 11–12, 18 owns exact P6 behavior. This is the sole normative P7 plan and order-tasks block for this WorkItem. It does not replace the separate main 0.6.0 campaign WorkItem's plan.

## 1. One cohesive task, not a set of independently executed fixes

The R3 proposal, human consent, physical writer/evidence, single transaction, recovery, repaired authority and Approval currentness are one cumulative semantic/effect change. Internal I1–I7 are ordered implementation checkpoints, **not** independent signed tasks or substitute Approval authority. Implement only the existing §11.2 design, no new state, second publisher, Stage Save repair, auto phase transition, compatibility branch or framework.

**Source forecast:** 19 existing production files in the proposed task scope, including `src/daemon/server.ts`, `src/installer/legacy-conversion.ts` and `ui/src/WorkItemContext.tsx`. The necessary **editable test forecast** is the three existing repair/recovery/sign-off test files and one new, single-purpose Readiness/Approval UI test file `tests/workflow-r3-repair-review.test.ts`; the previously listed `tests/workflow-browser-journey.test.ts` remains unchanged baseline regression evidence, and `tests/stage-command-input.test.ts` already contains the exact `LC-P04` input oracle and is likewise unchanged. None may be edited without a current user prompt naming the exact file and behavior. Reuse existing `src/daemon/run-evidence.ts`, `src/shell/runtime.ts` and `src/core/provider-contract.ts` without speculative edits. Current P3/P4/P6/WorkItem and project verification manifest amendments are **pre-signoff authority changes**, not an implementation worker's mutable signed scope. Any newly demonstrated semantic owner, public contract or additional source requiring authority change returns to DESIGN/PLAN before continuation; only the canonically permitted same-layer minimum physical decomposition variance remains available.

## 2. Ordered implementation steps and independent exit proofs

| Step | Existing sources and exact change | Exit proof |
|---|---|---|
| I1 — finding/request and first proposal | `src/core/stage-admission.ts`, `src/daemon/proposal-publication.ts`, `src/daemon/stage.ts`, `src/daemon/stage-prompt.ts`, `ui/src/ReadinessWorkspace.tsx`: expose existing-action **Request correction proposal**, send OPEN input referencing exact current R3 finding event id, not null-id chat; derive first upstream tuple only from that productive trigger and current target. Preserve original turn-time historical qualification separately from actionable current head and ordinary same-stage/GOVERNANCE roles. | V01/V02: request versus discussion, first proposal, historical reject/revision and stale/foreign refusal. |
| I2 — typed input/consent | `src/core/contracts.ts`, `src/core/stage-admission.ts`, `src/core/canonical.ts`, `src/daemon/stage-settlement.ts`, `src/daemon/run-history.ts`, `src/daemon/stage-feedback.ts`, `src/daemon/stage.ts`, `src/installer/legacy-conversion.ts`, `ui/src/ReadinessWorkspace.tsx`, `ui/src/WorkItemContext.tsx`: pure ordered-history classifier distinguishes finding-bound *productive* input, ordinary required/question/chat, and proposal-bound nonproductive consent/intent. The guarded repair command co-commits exact `HUMAN_INPUT_RECEIVED.text = parsed justification` without normalization; remove UI `submitRunInput` consent and obsolete `stageRunInputRefusal` repair bypass. Every historical/current trigger consumer uses the one classifier. | V01/V03/V06/V12: permitted request, no consent provider turn, retained historical capture, exact original rationale. |
| I3 — guards, writer, dependency identity | `src/daemon/server.ts` calls the new guarded `src/daemon/stage-settlement.ts:submitReadinessRepair` wrapper: WorkItem guard then exact-path repository guard, once. Its unlocked body calls `src/daemon/proposal-publication.ts:adoptArtifactProposalUnlocked`; cold reconciliation keeps the existing `settleArtifactProposal` guarded wrapper and invokes the same unlocked settlement. Retire `src/daemon/artifact-commands.ts:repairReadinessArtifact` only for new repairs. After exact postimage/evidence, prepare authority with `materializeArtifacts=false` and retain/reverify immutable Order-source bytes before SQL. In **one final transaction**, preserve each selected receipt/conformance-bound upstream lifecycle ArtifactRef by its exact persisted id, refusing equivalent-snapshot substitution; resolve/store only provisional supporting material by complete snapshot, and insert edges with those persisted ids alongside ADOPTED/receipt/conformance/Run retirement. No nested guard or preliminary DB dependency effects. | V04/V05/V06/V12: actual foreign-key-valid closure, crash recovery, exact justification, single writer and unchanged ordinary Save. |
| I4 — historical and current authority | `src/core/stage-admission.ts`, `src/core/workflow-observation.ts`, `src/daemon/authority.ts`, `src/daemon/run-history.ts`, `src/daemon/stage-feedback.ts`, `src/daemon/coordinator.ts`, `src/daemon/stage.ts`: verify each prior upstream proposal at its original finding/request turn for feedback only; actionable head/receipt uses present identity. Select latest applicable owner receipt with exact persisted dependency closure/conformance/evidence, never first hash/Run; keep original R3 phase epoch for fresh independent terminal-predecessor Run. Remove redundant coordinator interpretation. | V02/V07/V08 plus rejected/superseded history, sequential repair and changed-source/Return negatives. |
| I5 — Approval and UI | `src/daemon/approval-authority.ts`, `src/daemon/stage-prompt.ts`, `ui/src/ReadinessWorkspace.tsx`, `ui/src/WorkItemWorkspace.tsx`: pending accepted R3 publication is unsettled effect, not automatic staleness; sign-off exact current committed package only; show classified actual failure/recovery through existing workbench primitives. No GET-side reconciliation or UI authority. | V09/V10/V11: phase held, exact sign-off/refusal, useful failure action. |
| I6 — authorized behavioral verification (P8) | After implementation, run only the **individually named** `r3-rp-*` test identities declared in §3, never a multi-file regression command. Any test edit requires a separate current user instruction naming its exact file and targeted behavior; the signed task does not grant permission. Preserve prior legitimate tests and no new fixture framework. | Actual exact-case V01–V12 results and immutable V3 gate evidence, never presumed P7 proof. |
| I7 — integrated architecture/QA | Audit one cohesive implementation diff against semantic owners, pure core/daemon/shell/browser direction, single physical writer, actual source/test scope and minimum change. P8 uses the existing mechanical `dependency-lock`/`typecheck`/`build` gates and only exact behavior gates admitted in the **pre-signoff §3 verification contract**, with V4/V6 semantic review and V7 invalidation rules. This documentation authorizes no test execution or implementation. | Actual signed criterion-specific P8 evidence and independently judged minimum-sufficient result, never asserted in advance. |

**Architecture checkpoint:** after I2, before I3, prove the single productive-request/consent interpretation. After I3, before I4, verify the implemented WorkItem/path guard transfer, one writer, physical evidence, persisted dependency identity, atomic settlement and interrupted-intent recovery. After I4, before I5, prove latest-receipt precedence and original R3 human epoch. A divergence returns to owning DESIGN/PLAN; it cannot be patched by another fallback or semantic owner.

## 3. Verification ownership and limits

The P7 signed proof mechanism is the existing `pontivus-order.toml [verification]` registry and P6 §§13/38/40. **Each `r3-rp-*` gate invokes one exact named Bun test** with a literal file path and anchored `--test-name-pattern`; there is no joined regression, new runner, or parallel proof registry. A missing test identity must fail, not receive credit. This plan specifies the prospective names and independent oracles, not an assertion that tests have been implemented or run. The nine declared per-gate ceilings total **260 seconds**, reserving 40 seconds within the repository's five-minute routine-verification envelope for startup/cleanup; this is a **planning bound, not measured runtime**. Before native sign-off establish that each future exact test, its external fixture and the real combined execution fit those limits. A failing budget requires a narrower lawful oracle or an owning PLAN correction, never a longer joined suite.

| Gate / exact test identity | File / actual status | Independent public-boundary oracle |
|---|---|---|
| `r3-rp-input` — `LC-P04 input binds OPEN or the exact required question` | `tests/stage-command-input.test.ts` — existing, unchanged | `GW-FR-204`: one correct required-input answer, no duplicate/foreign/null bypass and no human phase decision; ordinary input remains productive (V03 preservation). |
| `r3-rp-proposal` — `R3-RP-PROPOSAL` | `tests/stage-readiness-repair.test.ts` — **proposed rewrite of obsolete synthetic tests**, not present | Current finding-bound request produces the *first* exact upstream proposal with zero prior CREATED; ordinary discussion/foreign finding cannot; rejected/superseded prior proposal remains lawful history but not the current actionable head (V01/V02). |
| `r3-rp-consent` — `R3-RP-CONSENT` | `tests/stage-readiness-repair.test.ts` — proposed, not present | Guarded repair Accept creates exactly the original same-Run, nonproductive consent+intent pair with byte-exact rationale, not provider input/Stage Save; wrong/head/stale/busy request makes no mutation (V03/V06). |
| `r3-rp-settlement` — `R3-RP-SETTLEMENT` | `tests/stage-publication-recovery.test.ts` — proposed, not present | Actual postimage and physically reread evidence, exact persisted receipt-bound lifecycle ids despite equivalent snapshots, persisted provisional supporting material and FK-valid dependency closure; one ADOPTED/receipt/conformance/Run settlement (V04). |
| `r3-rp-recovery` — `R3-RP-RECOVERY` | `tests/stage-publication-recovery.test.ts` — proposed, not present | C0–C4 interruption, already-written postimage/evidence, lost response and duplicate return preserve original intent/text/receipt once; changed source/mode/identity refuses, and ordinary same-stage/GOVERNANCE publication plus historical Stage Save remain lawful (V05/V06/V12). |
| `r3-rp-review` — `R3-RP-REVIEW` | `tests/workflow-r3-signoff-return.test.ts` — proposed, not present | Readiness reached history and exact typed upstream owner/reason survive lawful Return and repeated repair; only the latest applicable owner/conformance/evidence wins. Original R3 human epoch admits fresh independent review and Advance without inherited model PASS (V07/V08). |
| `r3-rp-approval` — `R3-RP-APPROVAL` | `tests/workflow-r3-signoff-return.test.ts` — proposed, not present | Pending accepted R3 publication retains phase and blocks signing pending settlement; after recovery only exact current committed package signs, while true drift/uncommitted PLAN/R3/source refuses without GET mutation (V09/V10). |
| `r3-rp-readiness-ui` — `R3-RP-READINESS-UI` | `tests/workflow-r3-repair-review.test.ts` — **proposed new public UI boundary**, not present | Readiness shows current verdict/finding/package over ordinary Run history, but actual required input takes attention precedence; exposes the exact finding-specific Request correction proposal without ordinary-discussion mutation and shows classified blocked/failed diagnostic with admissible action (V01/V11). |
| `r3-rp-approval-ui` — `R3-RP-APPROVAL-UI` | Same proposed new UI file, not present | Approval shows exact package meaning/scope and adjacent sign-off, never treats pending/changed material as current or authorizes an unreviewed package (V09/V10). |

These are **nine distinct invocations**, not nine implementation tasks; they bind the six existing P3 acceptanceRefs as the sole `criterionProofs` in §5. Each gate must produce a genuine `GATE_PASSED` on the current reviewer Run at V3 and be independently judged sufficient at V4; no `typecheck`/`build` event replaces a behavioral oracle. One existing `LC-P04` test is a regression proof, not a claim about new repair behavior. The current `tests/stage-readiness-repair.test.ts` (145 physical lines), publication recovery (103) and R3 sign-off Return (107) must satisfy `GW-DOC-VALIDATION-STANDARD` §6.1 **by replacing obsolete content or adding only distinct permitted cases**, never append past 150 lines or move bodies into a harness to evade that limit. The new UI file must stay within 150 lines and reuse existing true external-boundary fixture facilities without duplicating business logic. The existing browser-journey regressions remain unchanged; their source may be imported for fixture reuse but a name-filtered gate may not execute those unrelated test identities.

**Authorization / readiness:** `AGENTS.md` requires a current user prompt naming each exact test file and target behavior before any test edit; this PLAN and the manifest declarations are **not permission**. No new test was authored or run for this documentation change, and an unimplemented test name is not existing coverage. The native WorkItem must not claim readiness on these declarations alone: independently verify that the future exact-name selectors actually execute one non-skipped literal-oracle case each, the four editable test files obey the size/runtime limits, and the complete signed criterion bindings can genuinely discharge B01–B09/V01–V12. If any target is missing, the aggregate resource budget is exceeded, or a criterion is unproved, refuse sign-off and correct the existing PLAN/manifest rather than silently broadening verification. The signed candidate remains minimum-sufficient and retains V4/V6/V7 review.
## 4. Done and execution boundary

The operator can request a first finding-qualified correction, consent once without provider replay, recover original intent and real evidence, independently review the repaired current package and sign only its exact committed baseline. Negative cases retain no hidden writes, duplicate receipts or AI phase choices. **P7 completeness is not P8 success:** the nine exact-name bindings are declared but eight tests, test-edit permission and independent pre-signoff adequacy/budget review remain outstanding; actual V01–V12 passage, independent architecture/behavior review and human R3/Approval remain separate P8/human obligations.

Before code execution, the native WorkItem must have adopted this current R2/DESIGN/PLAN sequence and cleared its governing campaign/authorization gates. Publication of these Markdown files does not create an Order stage decision or Approval.

## 5. Sole proposed task block — proof targets declared, approval pending

This remains the one cumulative task. Its nine distinct, exact-name gate identities and six `criterionProofs` resolve through the current manifest under P6 §§13/40; no joined gate remains. The eight proposed tests are not yet authored or authorized, so the block is **not approved, not proven adequate and not executable by this documentation alone**. Native R3 must independently establish readiness and human sign-off before execution; I1–I7 remain internal steps.

```order-tasks
{
  "version": 1,
  "tasks": [
    {
      "id": "R3-REPAIR-CLOSURE",
      "objective": "Close exact finding-qualified R3 repair proposal admission, separate human confirmation, single crash-safe publication intent and receipt, fresh R3 review, and current Approval authority without an additional lifecycle state or writer.",
      "dependsOn": [],
      "scope": [
        "src/core/contracts.ts",
        "src/core/stage-admission.ts",
        "src/daemon/proposal-publication.ts",
        "src/daemon/stage-settlement.ts",
        "src/daemon/artifact-commands.ts",
        "src/daemon/stage.ts",
        "src/daemon/stage-prompt.ts",
        "src/daemon/authority.ts",
        "src/daemon/approval-authority.ts",
        "ui/src/ReadinessWorkspace.tsx",
        "ui/src/WorkItemWorkspace.tsx",
        "tests/stage-readiness-repair.test.ts",
        "tests/stage-publication-recovery.test.ts",
        "tests/workflow-r3-signoff-return.test.ts",
        "tests/workflow-r3-repair-review.test.ts",
        "src/core/canonical.ts",
        "src/core/workflow-observation.ts",
        "src/daemon/run-history.ts",
        "src/daemon/stage-feedback.ts",
        "src/daemon/coordinator.ts",
        "src/daemon/server.ts",
        "src/installer/legacy-conversion.ts",
        "ui/src/WorkItemContext.tsx"
      ],
      "exclusions": [],
      "acceptanceRefs": [
        "GW-FR-204-EXACT-HUMAN-INPUT-OWNERSHIP",
        "GW-FR-207-PROPOSAL-AUTHORITY-BOUNDARY",
        "GW-FR-211-READINESS-RETURN-CONTINUITY",
        "GW-FR-212-APPROVAL-PURITY-AND-CURRENTNESS",
        "GW-FR-221-READINESS-REVIEW-HIERARCHY",
        "GW-FR-222-APPROVAL-REVIEW-HIERARCHY"
      ],
      "changeSurface": [
        "src/core/contracts.ts",
        "src/core/stage-admission.ts",
        "src/daemon/proposal-publication.ts",
        "src/daemon/stage-settlement.ts",
        "src/daemon/artifact-commands.ts",
        "src/daemon/stage.ts",
        "src/daemon/stage-prompt.ts",
        "src/daemon/authority.ts",
        "src/daemon/approval-authority.ts",
        "ui/src/ReadinessWorkspace.tsx",
        "ui/src/WorkItemWorkspace.tsx",
        "tests/stage-readiness-repair.test.ts",
        "tests/stage-publication-recovery.test.ts",
        "tests/workflow-r3-signoff-return.test.ts",
        "tests/workflow-r3-repair-review.test.ts",
        "src/core/canonical.ts",
        "src/core/workflow-observation.ts",
        "src/daemon/run-history.ts",
        "src/daemon/stage-feedback.ts",
        "src/daemon/coordinator.ts",
        "src/daemon/server.ts",
        "src/installer/legacy-conversion.ts",
        "ui/src/WorkItemContext.tsx"
      ],
      "gateIds": [
        "dependency-lock",
        "typecheck",
        "build",
        "r3-rp-input",
        "r3-rp-proposal",
        "r3-rp-consent",
        "r3-rp-settlement",
        "r3-rp-recovery",
        "r3-rp-review",
        "r3-rp-approval",
        "r3-rp-readiness-ui",
        "r3-rp-approval-ui"
      ],
      "criterionProofs": [
        {
          "acceptanceRef": "GW-FR-204-EXACT-HUMAN-INPUT-OWNERSHIP",
          "targets": [
            { "kind": "GATE", "id": "r3-rp-input" },
            { "kind": "GATE", "id": "r3-rp-consent" }
          ]
        },
        {
          "acceptanceRef": "GW-FR-207-PROPOSAL-AUTHORITY-BOUNDARY",
          "targets": [
            { "kind": "GATE", "id": "r3-rp-proposal" },
            { "kind": "GATE", "id": "r3-rp-consent" },
            { "kind": "GATE", "id": "r3-rp-settlement" }
          ]
        },
        {
          "acceptanceRef": "GW-FR-211-READINESS-RETURN-CONTINUITY",
          "targets": [
            { "kind": "GATE", "id": "r3-rp-settlement" },
            { "kind": "GATE", "id": "r3-rp-recovery" },
            { "kind": "GATE", "id": "r3-rp-review" }
          ]
        },
        {
          "acceptanceRef": "GW-FR-212-APPROVAL-PURITY-AND-CURRENTNESS",
          "targets": [
            { "kind": "GATE", "id": "r3-rp-approval" }
          ]
        },
        {
          "acceptanceRef": "GW-FR-221-READINESS-REVIEW-HIERARCHY",
          "targets": [
            { "kind": "GATE", "id": "r3-rp-readiness-ui" }
          ]
        },
        {
          "acceptanceRef": "GW-FR-222-APPROVAL-REVIEW-HIERARCHY",
          "targets": [
            { "kind": "GATE", "id": "r3-rp-approval-ui" }
          ]
        }
      ],
      "authorityRefs": [
        "GW-DOC-CANONICAL-CONTRACTS",
        "GW-DOC-LIFECYCLE-CONTEXT",
        "GW-DOC-MINIMUM-CHANGE",
        "GW-DOC-TECHNICAL-ARCHITECTURE",
        "GW-DOC-VALIDATION-STANDARD",
        "GW-DOC-WORK-LIFECYCLE",
        "GW-DOC-WORKBENCH-UX"
      ],
      "concernIds": [
        "core",
        "daemon",
        "ui",
        "verification"
      ]
    }
  ]
}
```
