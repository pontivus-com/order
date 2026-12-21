# Audit prompt — readiness repair solution design and implementation closure

Copy this prompt into a fresh-context reviewer session. It is read-only and must not change files, commit, or run whole suites.

```text
You are auditing an Order 0.6.0 feature for completeness and correctness. Work read-only in /home/vagrant/order on branch release/v0.6.0. Do not edit files, do not commit, do not push, and do not run whole test suites. Keep verification bounded.

Read these first:
- AGENTS.md (authority resolution, documentation discipline, test/verification limits, single checkout)
- pontivus-order.toml [refs]
- docs/order/work-items/work_3c02cce5-8623-4e50-8294-7357d69c2e2a/implementation-plan.md
- docs/order/work-items/work_3c02cce5-8623-4e50-8294-7357d69c2e2a/solution-design.md (§3 is the authoritative blocker-closure contract: what to deal with, how to deal with it, acceptance proof)
- docs/order/work-items/work_3c02cce5-8623-4e50-8294-7357d69c2e2a/audit-prompt.md
- docs/contracts/canonical-contracts.md §11.2, §12, §6, §21, §38
- docs/requirements/work-lifecycle.md, lifecycle-context.md, markdown-workbench.md, workbench.md
- docs/architecture/technical-architecture.md and workbench-theme.md

Audit the actual working-tree diff (git status, git diff) against the committed baseline 96b4e37a. Answer these questions with exact file:line evidence:

1. Canonical authority:
   - Is GW-DOC-CANONICAL-CONTRACTS §11.2 the single owner of readiness repair, with only local consequences in other documents citing it?
   - Is there any shadow specification, new canonical identifier, waived review PASS, or silent allowance of provider-only consent?
   - Are the receipt fields (proposalEventId, consentEventId), chat-consent semantics, and "no owning-stage rerun" rule consistent across all docs and code?

2. Code correctness and integration:
   - Does src/core/contracts.ts define ReadinessRepairCommand and READINESS_REPAIR_RECORDED consistently with §11.2?
   - Does readinessRepairIsAdmitted bind exact advisory target, proposal tuple, following HUMAN_INPUT_RECEIVED consent, no active Run/Save/publication, upstream owner, pre-signoff stage, and package hash at signoff?
   - Does POST /api/work-items/:id/readiness-repair exist in src/daemon/server.ts with guarded receipt custody?
   - Does submitReadinessRepairUnlocked verify guard fields and package hash, call repairReadinessArtifact, append the receipt, emit repair-bound CONFORMANCE_PASSED, store dependency edges, and avoid editing any Approval or historical ArtifactRef?
   - Is humanAcceptedStageArtifact wired to readinessRepairReceiptArtifact with last-receipt-wins and current-byte proof?
   - Does stage-feedback / provider admission admit exactly one repair proposal for the finding-named artifact and no general upstream proposal path?

3. UI and theming compliance:
   - Is the Readiness findings surface read-only, with the existing ActivityComposer used for chat and the exact proposal presented for review before consent?
   - Are there no raw textarea/repair form/panel, no new primitive, no local CSS/color, and no second theme state?
   - Are labels, name, aria-live status, focus-visible, hover, keyboard submit, reduced-motion, and dialog focus handled by approved primitives?

4. Separation of concerns / DRY:
   - Name every pure decision owner, daemon orchestration owner, shell effect owner, and UI presentation owner.
   - Identify duplicated predicates, duplicated extraction, or business logic in the browser.
   - Identify any new module/service/DTO/parallel representation that violates minimum change.

5. Verification evidence:
   - Run only: bun run format:check; bun run lint; bunx tsc --noEmit; bun test tests/stage-readiness-repair.test.ts.
   - Report exact results. Do not run whole suites or create tests.
   - Check that the test is bounded (<=150 lines, <=25 lines/function, <=2 helpers, literal oracle) and covers proposal+consent admission and refusals.

6. End-to-end closure:
   - Trace one flow from R3 typed finding -> chat reply -> exact proposal presented -> human consent -> repair command -> new ArtifactRef -> receipt -> repair conformance -> dependency rebind -> signoff-package HTTP 200.
   - State explicitly which steps are proven by code, which by test, and which are unverified.
   - Evaluate every B-row in solution-design.md §3 against its stated Acceptance proof; a row without that proof is not closed.
   - Check whether the daemon is deployed with these changes (installed app sources, UI rebuild, health) and whether the target WorkItem signoff-package still returns 200.

Output:
- A table of PASS / FAIL / UNVERIFIED findings with file:line evidence.
- A list of blockers that prevent calling the feature complete.
- A short verdict: complete and correct / complete but unverified / incomplete.
Do not propose edits; this is an audit only.
```
