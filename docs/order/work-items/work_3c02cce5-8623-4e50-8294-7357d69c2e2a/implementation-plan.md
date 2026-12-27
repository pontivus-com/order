<!-- Order template: defect-plan-v2; authority: GW-DOC-LIFECYCLE-CONTEXT-V2, GW-DOC-CANONICAL-CONTRACTS-V2, GW-DOC-SPECIFICATION-STANDARD-V2 -->
# Implementation plan — R3 Readiness repair and Approval closure

**Status:** Current corrective PLAN; pre-signoff verification manifest is updated, but revised behavioral test evidence, independent R3 review and human sign-off are still pending. This document authorizes neither implementation nor test editing.
**Authority:** solution-design.md is the WorkItem DESIGN; requirements.md its functional dispositions; GW-DOC-CANONICAL-CONTRACTS §§6, 11–12, 18 owns exact P6 behavior. This is the sole normative P7 plan and order-tasks block for this WorkItem. It does not replace the separate main 0.6.0 campaign WorkItem's plan.

## 1. One cohesive task, not a set of independently executed fixes

The R3 proposal, human consent, physical writer/evidence, single transaction, recovery, repaired authority and Approval currentness are one cumulative semantic/effect change. Internal I1–I7 are ordered implementation checkpoints, **not** independent signed tasks or substitute Approval authority. Implement only the existing §11.2 design, no new state, second publisher, Stage Save repair, auto phase transition, compatibility branch or framework.

**Source forecast:** 16 existing production files in the signed scope and the four exact existing tests *only after current user authorization of their named behavior*. Existing `src/daemon/run-evidence.ts`, `src/shell/runtime.ts`, `src/daemon/server.ts` and `src/core/provider-contract.ts` are mandatory read/consumer audit surfaces whose existing APIs should be reused without speculative edits. Current P3/P4/P6/WorkItem and project verification manifest amendments are **pre-signoff authority changes**, not an implementation worker's mutable signed scope. Any newly demonstrated semantic owner, public contract or additional source requiring authority change returns to DESIGN/PLAN before continuation; only the canonically permitted same-layer minimum physical decomposition variance remains available.

## 2. Ordered implementation steps and independent exit proofs

| Step | Existing sources and exact change | Exit proof |
|---|---|---|
| I1 — finding and first proposal | `src/core/stage-admission.ts`, `src/daemon/proposal-publication.ts`, `src/daemon/stage.ts`, `src/daemon/stage-prompt.ts`: first eligible R3 upstream tuple from typed current finding/source bytes plus explicit productive request, independent of CREATED; same tuple in prompt, schema and server validation; actual unsuperseded proposal head. Preserve ordinary same-stage/GOVERNANCE roles. | V01/V02: first possible, wrong or older tuple impossible. |
| I2 — nonproductive consent | `src/core/contracts.ts`, `src/core/stage-admission.ts`, `src/core/canonical.ts`, `src/daemon/stage-settlement.ts`, `src/daemon/run-history.ts`, `src/daemon/stage-feedback.ts`, `src/daemon/stage.ts`, `ui/src/ReadinessWorkspace.tsx`: one R3-only strict command and paired real consent+intent; `src/core/canonical.ts` owns the pure ordered-history pair classifier and history-aware `isProviderTurnTrigger` (no import back into stage admission); required-input/turn/feedback consumers share that meaning. Remove UI `submitRunInput` consent and stale sequence. | V03/V06: one pair/no provider turn; ordinary question/chat remains correct. |
| I3 — one writer and evidence | `src/daemon/proposal-publication.ts`, `src/daemon/stage-settlement.ts`, `src/daemon/artifact-commands.ts`: one existing WorkItem/path guard, unlocked publisher, original postimage/base/mode, `writeRunEvidence` plus readback under original R3 Run and one SQL ADOPTED/ArtifactRef/receipt/conformance/dependency/Run settlement. Delete new-repair Stage Save writer. Keep ordinary Save/recovery. | V04/V05/V06/V12: actual physical evidence, unique intent and settlement, no duplicate lock/write. |
| I4 — receipt and human epoch currentness | `src/core/stage-admission.ts`, `src/core/workflow-observation.ts`, `src/daemon/authority.ts`, `src/daemon/run-history.ts`, `src/daemon/stage-feedback.ts`, `src/daemon/coordinator.ts`, `src/daemon/stage.ts`: select latest applicable owner receipt and exact conformance/evidence/context/dependencies, not first repair or old provider Run; retain original human R3 phase epoch and admit fresh independent terminal-predecessor R3; retire redundant coordinator interpretation. | V07/V08 and changed-source/Return negative cases. |
| I5 — Approval and UI | `src/daemon/approval-authority.ts`, `src/daemon/stage-prompt.ts`, `ui/src/ReadinessWorkspace.tsx`, `ui/src/WorkItemWorkspace.tsx`: pending accepted R3 publication is unsettled effect, not automatic staleness; sign-off exact current committed package only; show classified actual failure/recovery through existing workbench primitives. No GET-side reconciliation or UI authority. | V09/V10/V11: phase held, exact sign-off/refusal, useful failure action. |
| I6 — independent behavior | Update only the four named existing test files with **separate explicit user authorization**. Replace superficial ref-only assertions with literal public-boundary tests covering V01–V12. Respect ≤150 lines/file, ≤25 lines/test, at most two small helpers and mock true external boundaries only. Do not add a test framework or split tests solely to evade limits. The current manifest gate `r3-repair-behavior` runs those four files; do not claim it passes until actually executed on candidate bytes. | Exact full V01–V12 behavioral proof, current gate output, no skipped cases. |
| I7 — integrated architecture/QA | One coherent candidate diff; check semantic owners, pure core/daemon/shell/browser direction, physical effect isolation, same-layer necessity, no obsolete dual path and real source/test scope. Existing `dependency-lock`, `typecheck`, `build` plus the target behavior gate and independent V4/V6 semantic reviews; rerun invalidated gates under normal V7 rules. | All criterion-specific P8 evidence and independently judged minimum-sufficient result. |

**Architecture checkpoint:** after I2, before I3, prove one consent interpretation and one WorkItem/path mutation boundary. After I3, before I4, prove physical evidence, transaction ordering and single interrupted-intent reconciliation. After I4, before I5, prove latest-receipt precedence and original R3 human epoch. A divergence stops for owning DESIGN/PLAN correction; it cannot be patched through a parallel fallback or new semantic owner.

## 3. Verification ownership and limits

| Existing public test file | Required independent behavior and coverage disposition |
|---|---|
| `tests/stage-readiness-repair.test.ts` | V01/V02 first typed proposal and exact current head; V03 pure nonproductive consent classification; V06 stale/foreign/required-input refusal; V07 exact receipt-specific repair match (not merely nonempty EvidenceRef). Replace obsolete synthetic-only assertions, do not append past file limit. |
| `tests/stage-publication-recovery.test.ts` | V04/V05 actual postimage/evidence/ADOPTED transaction and C0–C4 restarts/lost response, V06 conflict retention, V12 ordinary adoption and historical Save preservation. Mock external boundaries only. |
| `tests/workflow-r3-signoff-return.test.ts` | V04 daemon durable settlement; V07 multiple owners/sequential repairs/intervening Return; V08 fresh R3 human epoch without inherited PASS; V09 pending accepted R3 publication; V10 exact committed package and stale refusal. |
| `tests/workflow-browser-journey.test.ts` | V03 single Accept command/no provider turn, V09 publication state, V11 exact failure diagnostic and operator action. Keep unrelated valid journey regression intact. |

**Real verification binding.** `pontivus-order.toml [verification.r3-repair-behavior]` is the narrowly added project-owned gate using existing Bun test runner: `bun test tests/stage-readiness-repair.test.ts tests/stage-publication-recovery.test.ts tests/workflow-r3-signoff-return.test.ts tests/workflow-browser-journey.test.ts`, cwd `.`, timeout 300 seconds, standard `PATH/HOME/TMPDIR` environment. It adds no test harness or runtime dependency. The signed task includes this exact gate in `gateIds` and uses it as each functional acceptanceRef's `criterionProofs` target; the other three existing gates remain required mechanical checks. The V4 reviewer must independently inspect **individual literal oracles and current evidence** for V01–V12; one passing gate alone does not establish all semantic criteria. `GW-DOC-CANONICAL-CONTRACTS` §§38/40 own actual citation validation and V0–V7 proof; no fabricated pass or new registry.

**Permission and evidence:** `AGENTS.md` forbids modifying any test absent a **current user prompt explicitly naming that exact file and its target behavior**. This PLAN names future required tests but does not grant the permission. If that permission is unavailable, or if the declared gate's existing tests have not been upgraded and actually verified, implementation cannot claim functional acceptance or readiness. Do not run whole suites, relax the independent oracle, alter unsigned authority from a signed worker or use typecheck/build as substitute evidence. Test size, integration environment and bounded runtime are verified from actual results, never inferred.

## 4. Done and execution boundary

The operator can request a first finding-qualified correction, consent once without provider replay, recover original intent and real evidence, independently review the repaired current package and sign only its exact committed baseline. Negative cases retain no hidden writes, duplicate receipts or AI phase choices. **P7 completion is not P8 success:** actual V01–V12 results, gate execution, independent architecture/behavior review and human R3/Approval are still required; unrun tests provide no PASS.

Before code execution, the native WorkItem must have adopted this current R2/DESIGN/PLAN sequence and cleared its governing campaign/authorization gates. Publication of these Markdown files does not create an Order stage decision or Approval.

## 5. Sole canonical signed-task block

This block remains the sole cumulative task. Its criterion targets now include a real project-declared, targeted behavior gate; individual criterion sufficiency is still independently reviewed under P6 §§38/40. I1–I7 are internal checkpoints, not extra tasks.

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
        "tests/workflow-browser-journey.test.ts",
        "src/core/canonical.ts",
        "src/core/workflow-observation.ts",
        "src/daemon/run-history.ts",
        "src/daemon/stage-feedback.ts",
        "src/daemon/coordinator.ts"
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
        "tests/workflow-browser-journey.test.ts",
        "src/core/canonical.ts",
        "src/core/workflow-observation.ts",
        "src/daemon/run-history.ts",
        "src/daemon/stage-feedback.ts",
        "src/daemon/coordinator.ts"
      ],
      "gateIds": [
        "dependency-lock",
        "typecheck",
        "build",
        "r3-repair-behavior"
      ],
      "criterionProofs": [
        {
          "acceptanceRef": "GW-FR-204-EXACT-HUMAN-INPUT-OWNERSHIP",
          "targets": [
            {
              "kind": "GATE",
              "id": "r3-repair-behavior"
            }
          ]
        },
        {
          "acceptanceRef": "GW-FR-207-PROPOSAL-AUTHORITY-BOUNDARY",
          "targets": [
            {
              "kind": "GATE",
              "id": "r3-repair-behavior"
            }
          ]
        },
        {
          "acceptanceRef": "GW-FR-211-READINESS-RETURN-CONTINUITY",
          "targets": [
            {
              "kind": "GATE",
              "id": "r3-repair-behavior"
            }
          ]
        },
        {
          "acceptanceRef": "GW-FR-212-APPROVAL-PURITY-AND-CURRENTNESS",
          "targets": [
            {
              "kind": "GATE",
              "id": "r3-repair-behavior"
            }
          ]
        },
        {
          "acceptanceRef": "GW-FR-221-READINESS-REVIEW-HIERARCHY",
          "targets": [
            {
              "kind": "GATE",
              "id": "r3-repair-behavior"
            }
          ]
        },
        {
          "acceptanceRef": "GW-FR-222-APPROVAL-REVIEW-HIERARCHY",
          "targets": [
            {
              "kind": "GATE",
              "id": "r3-repair-behavior"
            }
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
