<!-- Order template: defect-plan-v2; authority: GW-DOC-LIFECYCLE-CONTEXT-V2, GW-DOC-CANONICAL-CONTRACTS-V2, GW-DOC-SPECIFICATION-STANDARD-V2 -->
# Implementation plan — R3 Readiness repair and Approval closure

**Status:** Corrected P7 implementation forecast, **NOT SIGNABLE** pending lawful criterion-proof gate definition, explicit test-edit permission and independent R3 review. No code or test edit is authorized by this document.
**Authority:** solution-design.md is the WorkItem DESIGN; requirements.md its functional dispositions; GW-DOC-CANONICAL-CONTRACTS §§6, 11–12, 18 owns exact P6 behavior. This is the sole normative P7 plan and order-tasks block for this WorkItem. It does not replace the separate main 0.6.0 campaign WorkItem's plan.

## 1. One cohesive task, not a set of independently executed fixes

The R3 proposal, human consent, physical writer/evidence, single transaction, recovery, repaired authority and Approval currentness are one cumulative semantic/effect change. Internal I1–I7 are ordered implementation checkpoints, **not** independent signed tasks or substitute Approval authority. Implement only the existing §11.2 design, no new state, second publisher, Stage Save repair, auto phase transition, compatibility branch or framework.

**Source forecast:** 19 existing production files in the proposed task scope, including the demonstrated guarded HTTP caller `src/daemon/server.ts`, historical provenance consumer `src/installer/legacy-conversion.ts`, and instruction-evidence consumer `ui/src/WorkItemContext.tsx`. The four existing test files are **assessment/forecast only** until a current user prompt names each exact test and target behavior. Existing `src/daemon/run-evidence.ts`, `src/shell/runtime.ts` and `src/core/provider-contract.ts` are inspected and reused rather than edited without a new proved necessity. Current P3/P4/P6/WorkItem and project verification manifest amendments are **pre-signoff authority changes**, not an implementation worker's mutable signed scope. Any newly demonstrated semantic owner, public contract or additional source requiring authority change returns to DESIGN/PLAN before continuation; only the canonically permitted same-layer minimum physical decomposition variance remains available.

## 2. Ordered implementation steps and independent exit proofs

| Step | Existing sources and exact change | Exit proof |
|---|---|---|
| I1 — finding/request and first proposal | `src/core/stage-admission.ts`, `src/daemon/proposal-publication.ts`, `src/daemon/stage.ts`, `src/daemon/stage-prompt.ts`, `ui/src/ReadinessWorkspace.tsx`: expose existing-action **Request correction proposal**, send OPEN input referencing exact current R3 finding event id, not null-id chat; derive first upstream tuple only from that productive trigger and current target. Preserve original turn-time historical qualification separately from actionable current head and ordinary same-stage/GOVERNANCE roles. | V01/V02: request versus discussion, first proposal, historical reject/revision and stale/foreign refusal. |
| I2 — typed input/consent | `src/core/contracts.ts`, `src/core/stage-admission.ts`, `src/core/canonical.ts`, `src/daemon/stage-settlement.ts`, `src/daemon/run-history.ts`, `src/daemon/stage-feedback.ts`, `src/daemon/stage.ts`, `src/installer/legacy-conversion.ts`, `ui/src/ReadinessWorkspace.tsx`, `ui/src/WorkItemContext.tsx`: pure ordered-history classifier distinguishes finding-bound *productive* input, ordinary required/question/chat, and proposal-bound nonproductive consent/intent. The guarded repair command co-commits exact `HUMAN_INPUT_RECEIVED.text = parsed justification` without normalization; remove UI `submitRunInput` consent and obsolete `stageRunInputRefusal` repair bypass. Every historical/current trigger consumer uses the one classifier. | V01/V03/V06/V12: permitted request, no consent provider turn, retained historical capture, exact original rationale. |
| I3 — guards, writer, dependency identity | `src/daemon/server.ts` calls the new guarded `src/daemon/stage-settlement.ts:submitReadinessRepair` wrapper: WorkItem guard then exact-path repository guard, once. Its unlocked body calls `src/daemon/proposal-publication.ts:adoptArtifactProposalUnlocked`; cold reconciliation keeps the existing `settleArtifactProposal` guarded wrapper and invokes the same unlocked settlement. Retire `src/daemon/artifact-commands.ts:repairReadinessArtifact` only for new repairs. After exact postimage/evidence, prepare authority with `materializeArtifacts=false`, retain/reverify immutable Order-source bytes before SQL, then **inside one final transaction** look up/store complete material ArtifactRefs and their persisted dependency ids before inserting edges with ADOPTED/receipt/conformance/Run retirement. No nested guard or preliminary DB dependency effects. | V04/V05/V06/V12: actual foreign-key-valid closure, crash recovery, exact justification, single writer and unchanged ordinary Save. |
| I4 — historical and current authority | `src/core/stage-admission.ts`, `src/core/workflow-observation.ts`, `src/daemon/authority.ts`, `src/daemon/run-history.ts`, `src/daemon/stage-feedback.ts`, `src/daemon/coordinator.ts`, `src/daemon/stage.ts`: verify each prior upstream proposal at its original finding/request turn for feedback only; actionable head/receipt uses present identity. Select latest applicable owner receipt with exact persisted dependency closure/conformance/evidence, never first hash/Run; keep original R3 phase epoch for fresh independent terminal-predecessor Run. Remove redundant coordinator interpretation. | V02/V07/V08 plus rejected/superseded history, sequential repair and changed-source/Return negatives. |
| I5 — Approval and UI | `src/daemon/approval-authority.ts`, `src/daemon/stage-prompt.ts`, `ui/src/ReadinessWorkspace.tsx`, `ui/src/WorkItemWorkspace.tsx`: pending accepted R3 publication is unsettled effect, not automatic staleness; sign-off exact current committed package only; show classified actual failure/recovery through existing workbench primitives. No GET-side reconciliation or UI authority. | V09/V10/V11: phase held, exact sign-off/refusal, useful failure action. |
| I6 — executable criterion proof (pre-signoff blocker) | First obtain explicit user authorization for each exact test identity/target behavior, then determine minimal public-boundary literal oracles for V01–V12 under the existing test-file limits. Do not join test files/regressions, invent test names as existing, create a harness or relax unrelated assertions. Once actual test identities and lawful execution are established, amend this **unsigned** PLAN and manifest with non-joined, bounded gates and one legitimate independent criterionProof target per acceptanceRef. This is required before R3 readiness/sign-off and does **not** itself authorize test editing. | Proved admissible non-joined test identities, proper criterionProof mappings and independent reviewer sufficiency; NOT READY until established. |
| I7 — integrated architecture/QA | Audit one cohesive implementation diff against semantic owners, pure core/daemon/shell/browser direction, single physical writer, actual source/test scope and minimum change. Later P8 verification must use the existing mechanical `dependency-lock`/`typecheck`/`build` gates and **only** the exact independently admitted behavior gates established at I6, with V4/V6 semantic review and V7 invalidation rules. No test execution or implementation is authorized by this documentation. | Actual signed criterion-specific P8 evidence and independently judged minimum-sufficient result, never asserted in advance. |

**Architecture checkpoint:** after I2, before I3, prove one consent interpretation and one WorkItem/path mutation boundary. After I3, before I4, prove physical evidence, transaction ordering and single interrupted-intent reconciliation. After I4, before I5, prove latest-receipt precedence and original R3 human epoch. A divergence stops for owning DESIGN/PLAN correction; it cannot be patched through a parallel fallback or new semantic owner.

## 3. Verification ownership and limits

The current source documents V01–V12 and B01–B09, but no currently authorized test coverage proves that set. The four existing test files are a *source/coverage forecast*, not a pre-authorized omnibus test job. Under `AGENTS.md` §Engineering and targeted testing, agent execution permits only an explicitly requested **exact test identity**; joined regressions, whole-file test campaigns and an omnibus final-gate exception are prohibited. The former `[verification.r3-repair-behavior]` joined four full files and was removed from `pontivus-order.toml`; it must not remain a `gateId` or `criterionProofs` target.

| Existing test surface | Distinct prospective oracles (not authorized edits) |
|---|---|
| `tests/stage-readiness-repair.test.ts` | V01/V02 exact finding-request versus ordinary chat; original-turn historical proposal vs current head; V03 required-input/consent classification, V06 negative admission. |
| `tests/stage-publication-recovery.test.ts` | V04/V05/V06 real postimage/evidence, C0–C4 original-justification and persisted dependency closure after crashes; V12 ordinary Save/reconciliation preservation. |
| `tests/workflow-r3-signoff-return.test.ts` | V04/V07/V08 fresh R3 and exact repaired dependencies; V09/V10 pending/stale/current Approval. |
| `tests/workflow-browser-journey.test.ts` | V03 finding Request versus consent UI, V09 pending publication and V11 actual failure action; preserve existing unrelated journeys. |

**Readiness blocker, not an implementation workaround.** Before human R3 readiness/sign-off, explicitly authorize the necessary exact test identities/target behaviors, inspect their feasible independent literal oracles and ≤25-line-test/≤150-line-file constraints, and establish an `AGENTS.md`-permitted *non-joined* logical verification gate or set of exact-identity gates through the project manifest. Bind each signed `acceptanceRef` to the actual applicable `gateId` under P6 §§38/40 and independent V4 semantic proof. Do not invent test identities, use unrun tests as evidence, or silently substitute `typecheck`/`build` as behavioral acceptance. No new harness/registry is justified. The sole proposed task below deliberately omits unproved new `criterionProofs`; **it is not signable until this existing P7 obligation is factually closed**. This remaining authorization/coverage prerequisite is independent of production DESIGN semantics.

## 4. Done and execution boundary

The operator can request a first finding-qualified correction, consent once without provider replay, recover original intent and real evidence, independently review the repaired current package and sign only its exact committed baseline. Negative cases retain no hidden writes, duplicate receipts or AI phase choices. **P7 completion is not P8 success:** before sign-off the missing lawful executable proof bindings must be completed; actual V01–V12 passage, independent architecture/behavior review and human R3/Approval remain P8/human obligations, not assumptions from existing tests.

Before code execution, the native WorkItem must have adopted this current R2/DESIGN/PLAN sequence and cleared its governing campaign/authorization gates. Publication of these Markdown files does not create an Order stage decision or Approval.

## 5. Sole proposed task block — unsigned until verification closure

This remains the only cumulative task; I1–I7 are ordered internal checkpoints. The prior joined test gate violated `AGENTS.md`; this structurally valid `order-tasks` proposal is **not signable** under P6 §40 until lawful exact-test gate identities and independent per-criterion proof bindings are incorporated before Approval.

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
        "tests/workflow-browser-journey.test.ts",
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
        "build"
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
