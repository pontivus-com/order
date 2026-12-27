<!-- Order template: defect-plan-v2; authority: GW-DOC-LIFECYCLE-CONTEXT-V2, GW-DOC-CANONICAL-CONTRACTS-V2, GW-DOC-SPECIFICATION-STANDARD-V2 -->
# Implementation plan — R3 Readiness repair and Approval closure

**Status:** Current corrective PLAN, pending human R3 review and explicit sign-off; no implementation or test-file edit is authorized by this document.
**Authority:** solution-design.md is the WorkItem DESIGN; requirements.md its functional dispositions; GW-DOC-CANONICAL-CONTRACTS §§6, 11–12, 18 owns exact P6 behavior. This is the sole normative P7 plan and order-tasks block for this WorkItem. It does not replace the separate main 0.6.0 campaign WorkItem's plan.

## 1. One cohesive task, not a set of independently executed fixes

Consent, adoption intent, file write, receipt, recovery and R3/Approval currentness have shared mutation and proof ownership. They must be implemented and validated as **one task** against one baseline. The steps below are internal ordered operations, not additional signed tasks, parallel task claims or a second task model.

**Target:** solution-design.md V01–V12 at their existing public boundaries, without an AI-controlled phase gate, new workflow, new persisted state, duplicate writer or generic recovery abstraction.

**Exact change forecast:** the 11 production source files listed in the signed block and four existing tests *only after exact test-file authorization*. The writer moves to the already-existing proposal-publication path; remove the redundant readiness-specific Stage Save writer. Do not modify ordinary src/daemon/stage-save.ts or src/daemon/coordinator.ts Stage Save recovery, src/core/lifecycle.ts, unrelated authoring modules, or P0–P6 sources during signed implementation. Any proved additional dependency must be presented for authority review before expanding the signed scope.

## 2. Ordered implementation steps and independent exit proofs

| Step | Exact source owner | Required change | Exit proof |
|---|---|---|---|
| I1 | src/core/stage-admission.ts; src/daemon/proposal-publication.ts; src/daemon/stage.ts | Derive first eligible upstream repair tuple from typed R3 finding/current bytes/explicit request, not prior CREATED; update verifyStageProposalApplicability for exact R3-upstream role; use same pure selector in provider prompt, output projection, server admission and later reproof; select actual current unsuperseded head. | V01/V02; no foreign/stale target; first proposal possible. |
| I2 | src/core/contracts.ts; src/daemon/stage-settlement.ts; ui/src/ReadinessWorkspace.tsx | Narrow existing ReadinessRepairCommand to R3-only exact source/Run/decision/event CAS and current proposal bytes. Accept calls the existing repair endpoint once, without submitRunInput, client-created consent ID or Approval/package guard. Reject/chat remain nonpublishing. | V03/V06; no extra provider turn or stale sequence. |
| I3 | src/daemon/proposal-publication.ts; src/daemon/stage-settlement.ts; src/daemon/artifact-commands.ts | Acquire one existing WorkItem mutation owner and one path claim, not nested locks. Co-commit exact human consent and original proposal ADOPTION_REQUESTED; use the existing content writer, not a Stage Save. Settle ADOPTED/new ArtifactRef/repair WorkItemDecision/repair-bound upstream CONFORMANCE_PASSED/dependencies/terminal R3 Run in one DB transaction; retire redundant repairReadinessArtifact. | V04; precisely one immutable output and one custody chain. |
| I4 | src/daemon/proposal-publication.ts; src/core/stage-admission.ts; src/daemon/authority.ts | Recover existing exact intent after interruption (C0–C4), no double write or receipt; prove matching consent in same R3 Run, immutable postimage/mode/target. Use receipt-specific matching conformance even after multiple repairs; preserve ordinary proposal and old Stage Save recovery. | V05/V06/V07/V12; no guessing or duplicate durable result. |
| I5 | src/daemon/stage.ts; src/core/stage-admission.ts; src/daemon/authority.ts | Keep repair receipt as artifact-only event, retire old R3 Run and admit exact explicit new same-phase attempt against repaired context using original human R3 phase epoch. No upstream Run, new phase receipt, auto Return or AI PASS prerequisite. | V07/V08. |
| I6 | src/daemon/approval-authority.ts; ui/src/WorkItemWorkspace.tsx; ui/src/ReadinessWorkspace.tsx; src/daemon/stage-prompt.ts | Distinguish pending accepted R3 publication from genuinely stale material before sign-off; show actual provider/conformance/repair diagnostic and admitted action. Prompt distinguishes human request for first proposal from explicit authorization to publish. Preserve the existing Review UI and package-hash owner. | V09/V10/V11. |
| I7 | Exact tests named in §3, then existing checks and compiler-resolved architecture review | Exercise the production/transport/recovery paths, not fabricated receipt fixtures only; verify core purity, one writer, all imports/owners, source compatibility, exact package closure and diff. | V01–V12 with literal independent oracles, no new harness. |

One active writer per source path. The implementation team may not add a second proposal/status meaning owner, new event stream, fallback execution branch, additional human checkpoint or unrelated refactor. Existing project/Order authority is not rewritten from implementation observations.

## 3. Verification ownership and limits

| Test file | Exact behavior to prove |
|---|---|
| tests/stage-readiness-repair.test.ts | V01 first proposal; V02 current head; V03 pure consent/intent admission; V04 exact receipt/conformance matching; V06 rejection predicates. |
| tests/stage-publication-recovery.test.ts | V05 four interruption windows and same-intent recovery; V06 malformed source/mode; V12 unchanged ordinary proposal/Stage Save handling. |
| tests/workflow-r3-signoff-return.test.ts | V04 actual daemon durable effects; V07 receipt-specific authority and fresh same-phase R3; V08 human Advance without model PASS; V09 pending R3 publication; V10 committed current package sign-off and stale refusals. |
| tests/workflow-browser-journey.test.ts | V03 one Accept command; V09 publication state; V11 actual R3 FAILED/BLOCKED diagnostic and admitted operator action. |

**Test permission:** AGENTS.md prohibits editing/creating test files absent a current user prompt explicitly naming each exact file and target behavior. This plan supplies targets but does not grant that permission. Run only permitted existing focused tests and existing bun run format:check, bun run lint, bun run tsc --noEmit. Use true external-boundary mocks; functions ≤25 lines, files ≤150 lines and ≤2 helpers for newly authorized test changes under GW-DOC-VALIDATION-STANDARD §6.1. No whole-suite or new testing framework.

**Signed criterion evidence:** The existing manifest only declares dependency-lock, typecheck and build for these concern owners. The signed block below binds the current available mechanical gates; this is **not** a claim that those gates prove the R3/Approval functional semantics. R3 must independently inspect the V01–V12 behavioral evidence and refuse sign-off if any signed acceptance criterion lacks adequate proof under GW-DOC-CANONICAL-CONTRACTS §38.1. Do not add a fictional gate, weaken the criterion, or mislabel typecheck as semantic proof. If the current material lacks sufficient independent verification, the owning Plan must be amended before actual sign-off; this is an explicit refusal condition, not implementation discretion.

## 4. Done and execution boundary

The operator can observe the finding and exact correction, approve one durable postimage without provider replay, recover all publication interruptions, obtain fresh current R3 authority, enter Approval, settle pending accepted R3 document publication and sign the exact current committed package. Negative cases refuse without hidden changes, duplicate receipts, invented conformance or automatic Return. All applicable tests/architecture reviews are actually passed and recorded. No source-level observation alone is a runtime PASS.

Before code execution, the native WorkItem must have adopted this current R2/DESIGN/PLAN sequence and cleared its governing campaign/authorization gates. Publication of these Markdown files does not create an Order stage decision or Approval.

## 5. Sole canonical signed-task block

This block describes one cohesive executable unit; I1–I7 are its internal procedure. Criterion targets are existing mechanical gates, not a substitute for the independent behavioral proofs above.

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
        "tests/workflow-browser-journey.test.ts"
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
        "tests/workflow-browser-journey.test.ts"
      ],
      "gateIds": [
        "dependency-lock",
        "typecheck",
        "build"
      ],
      "criterionProofs": [
        {
          "acceptanceRef": "GW-FR-204-EXACT-HUMAN-INPUT-OWNERSHIP",
          "targets": [
            {
              "kind": "GATE",
              "id": "typecheck"
            }
          ]
        },
        {
          "acceptanceRef": "GW-FR-207-PROPOSAL-AUTHORITY-BOUNDARY",
          "targets": [
            {
              "kind": "GATE",
              "id": "typecheck"
            }
          ]
        },
        {
          "acceptanceRef": "GW-FR-211-READINESS-RETURN-CONTINUITY",
          "targets": [
            {
              "kind": "GATE",
              "id": "typecheck"
            }
          ]
        },
        {
          "acceptanceRef": "GW-FR-212-APPROVAL-PURITY-AND-CURRENTNESS",
          "targets": [
            {
              "kind": "GATE",
              "id": "typecheck"
            }
          ]
        },
        {
          "acceptanceRef": "GW-FR-221-READINESS-REVIEW-HIERARCHY",
          "targets": [
            {
              "kind": "GATE",
              "id": "build"
            }
          ]
        },
        {
          "acceptanceRef": "GW-FR-222-APPROVAL-REVIEW-HIERARCHY",
          "targets": [
            {
              "kind": "GATE",
              "id": "build"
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
