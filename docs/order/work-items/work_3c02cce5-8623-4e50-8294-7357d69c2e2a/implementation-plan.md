<!-- Order template: defect-plan-v2; authority: GW-DOC-LIFECYCLE-CONTEXT-V2, GW-DOC-CANONICAL-CONTRACTS-V2, GW-DOC-SPECIFICATION-STANDARD-V2 -->
# Implementation plan — Readiness findings chat and complete closure

Status: **historical initial §11.2 task allocation**. The original implementation evidence and blocker tasks remain recorded here. The current R3 repair/Approval closure defects and exact corrective allocation are specified in [readiness-approval-closure-solution-implementation.md](readiness-approval-closure-solution-implementation.md). This file does not authorize renewed execution or create a second current PLAN; implementation remains governed by canonical P3/P6 and the current WorkItem P7 authority.

## Decision record (resolves the chat ↔ exact-bytes gap)

The Readiness surface is a **view plus the existing stage chat**, not an editor:

1. Findings are rendered read-only under `Findings and return owner`, with the typed `ReadinessReturnTarget` notice already committed in `96b4e37a`.
2. The operator responds through the existing `ActivityComposer` bound to the current R3 Run. That reply is `HUMAN_INPUT_RECEIVED` and is the authoritative human instruction/consent. Its `requestEventId` is the exact proposal id on the single Accept path (design B1/B3).
3. When a correction is required, the R3 Run emits an exact `ARTIFACT_PROPOSAL_CREATED` for the finding-named upstream artifact (narrowed under `GW-DOC-CANONICAL-CONTRACTS` §11.2). The operator confirms it in the same chat; the confirming `RunEventId` is recorded in the `READINESS_REPAIR_RECORDED` receipt as `consentEventId`, and the written bytes are proven equal to `proposal.event.content` (design B3).
4. The daemon applies the repair from that exact human-confirmed postimage: new `ArtifactRef`, append-only receipt, repair-bound `CONFORMANCE_PASSED` with non-empty repair evidence, dependency re-materialization, recomputed sign-off package. No owning-stage provider rerun and no full workflow loop.

This keeps the UI as chat-only and still satisfies the canonical requirement that exact bytes come from human-confirmed content. No provider assertion alone is consent.

## Ownership and path custody

| Task | Closes (design §3) | Paths | Owner |
|---|---|---|---|
| T0 | B8, B2 | `docs/**`, rejected HTML | Docs/canonical |
| T1 | B9 | `src/core/stage-admission.ts` | Core pure |
| T2 | B3 | `src/core/**`, `src/daemon/**`, `tests/**` | Core pure + daemon |
| T3 | B1, B10 (controls) | `ui/src/**` | UI |
| T4 | B4 | `src/core/**`, `src/daemon/**` | Core pure + daemon |
| T5 | B5 | `src/core/**`, `src/daemon/**` | Core pure + daemon |
| T6 | B7 | `tests/stage-readiness-repair.test.ts` | Verification |
| T7 | four bounded checks | none (commands only) | Coordinator |
| T8 | B6, B10 (smoke) | installed app, `dist/**` | Coordinator |
| T9 | B11 | `src/daemon/stage-settlement.ts`, `tests/**` | Daemon |
| T10 | B12 | `src/core/**`, `src/daemon/**` | Core + daemon |
| — | B13 (resolved: T6 core + T8 daemon smoke) | `tests/**`, deployed app | Verification + Coordinator |

One active writer per path. Coordinator alone stages/audits/commits. Branch:
`release/v0.6.0`. No worktree, no history rewrite.

## Tasks

### T0 — Rejected artifact and canonical type preservation (B8, B2)

**What to deal with.** Untracked
`docs/order/work-items/work_3c02cce5-…/readiness-repair-ui-design.html` (10,699
bytes) still exists, contrary to plan instruction and design B8. Canonical type
fields are already correct and must not drift.

**How to deal with it.** Delete exactly that one untracked HTML file. Preserve
`src/core/contracts.ts:1624-1625,1668-1669` as the mirror of
`docs/contracts/canonical-contracts.md:537-538` and §11.2:779; introduce no
parallel receipt type or second identifier.

**Acceptance proof.** File absent from `git status`; `git diff --check -- docs/`
exit 0; `bunx tsc --noEmit` clean.

### T1 — One pure repair-proposal predicate (B9)

**What to deal with.** The tuple match is duplicated in `src/daemon/stage.ts`
(two inline copies), `src/daemon/stage-feedback.ts` and
`ui/src/ReadinessWorkspace.tsx`; browser carries admission-shaped logic.

**How to deal with it.** Define one pure helper in
`src/core/stage-admission.ts`:
`admittedReadinessRepairProposal(workItemId, run, events): { target: ReadinessReturnTarget; proposal: Extract<RunEventPayload, { tag: "ARTIFACT_PROPOSAL_CREATED" }> } | null`.
Consume it in both `stage.ts` sites, `stage-feedback.ts`,
`ReadinessWorkspace.tsx`, `admittedProposalTuples` and
`readinessRepairIsAdmitted`. No new module/service/DTO/state owner.

**Acceptance proof.** One definition; named consumers only; no inline tuple
match outside core; `bunx tsc --noEmit` clean.

### T2 — Exact consent and postimage binding (B3)

**What to deal with.** `readinessRepairIsAdmitted` never checks
`consent.requestEventId === proposalEventId` nor that the written bytes equal
`proposal.event.content`; `stageRunInputRefusal` has no narrow allowance, so a
reply naming the proposal id is refused.

**How to deal with it.** Add `postimage: string` to `readinessRepairIsAdmitted`
and require exact equality with `proposal.event.content` plus consent
`requestEventId` bound to the proposal id, keeping all existing checks. Pass
`command.markdown` from `submitReadinessRepairUnlocked`. Keep the exact
current-hash CAS and distinct-postimage guard in `repairReadinessArtifact`. Add
the narrow allowance in `stageRunInputRefusal` before the check at
`stage-admission.ts:1227`; leave `stageInputIsAdmitted` (`:571-580`) and ordinary
chat semantics unchanged. Do not import shell `sha256` into core.

**Acceptance proof.** Core refuses a different `requestEventId`, differing
postimage, stale current bytes and unrelated chat; literal-oracle test covers
each; `bunx tsc --noEmit` clean.

### T3 — Single consent path and Accept/Reject controls (B1, C1–C3, B10)

**What to deal with.** `ui/src/http.ts:560-574` has no caller; no Accept/Reject
actions exist; `onSubmitted` is the only chat path and must stay refresh-only.
No command is built from the §2.4 guard-source table.

**How to deal with it.** In `ui/src/ReadinessWorkspace.tsx`, under the
exact-proposal notice (`:674-686`), render two existing `WorkbenchAction`
controls, enabled only with an admitted proposal, `mutationsDisabled === false`
and the selected R3 Run `RUNNING`/`WAITING_FOR_INPUT`. Accept: build the §2.4
command → `submitRunInput(run.id, text, repairProposal.id)` →
`submitReadinessRepair(workItem.id, { ...command, consentEventId: consent.id })`
→ refresh. Reject: `rejectProposal(repairProposal.id)` → `submitRunInput(...,
null)` on the same Run; never `startInteractiveRun` or `POST /runs`. No textarea,
form, panel, new primitive, local CSS/color or second theme state; a11y stays
with approved primitives.

**Acceptance proof.** Exactly one importer/caller of `submitReadinessRepair`;
both actions present with §2.1 gating; `onSubmitted` still refresh-only;
`bunx tsc --noEmit` clean; manual smoke recorded after T8.

### T4 — Receipt and conformance consumption (B4)

**What to deal with.** `repairReceiptEventId` is emitted but never read;
`CONFORMANCE_PASSED` carries `evidence: []`; no `repairEvidenceForReceipt`,
`conformanceEventMatchesRepair`, `admittedRepairCompletion` or v2 substitution;
all eight `admittedStageCompletion` call sites are unchanged.

**How to deal with it.** Implement the seven numbered changes in design B4:
the core evidence helper; `conformanceEventMatchesRepair` in
`src/core/governance.ts`; extended `admittedStageCompletion` plus
`admittedRepairCompletion`; the eight call-site updates; non-empty repair
evidence on the emitted event; the `repairReceiptEventId != null` branch in
`readStageConformanceFeedback`; and consumption in `authority.ts` and
`coordinator.ts`. No new event stream, state field or DTO.

**Acceptance proof.** Repair conformance carries non-empty evidence and is
consumed with no `STAGE_COMPLETED`; v2 feedback substitutes repair evidence;
ordinary completions unchanged; `bunx tsc --noEmit` clean.

### T5 — Provider tuple and prompt (B5)

**What to deal with.** No `repairContext` on `admittedProposalTuples`; seven
call sites unchanged; `stage-prompt.ts:290,292` still forbid in-place repair;
provider-contract untouched.

**How to deal with it.** Add the optional `repairContext` parameter, append one
R3 repair tuple from the T1 predicate, pass `{ run, events }` at the four
production call sites and keep no context at the three publication sites. Route
the tuple into prompt/schema/admission from that one source. Replace the two
contradictory prompt sentences at `stage-prompt.ts:290,292` with the
confirmation-gated exactly-one-proposal instruction; no general editor path, no
provider-emittable receipt/consent/conformance.

**Acceptance proof.** Exactly one repair tuple in R3 context, none elsewhere;
prompt consistent with §11.2; `bunx tsc --noEmit` clean.

### T6 — Bounded sufficient test (B7)

**What to deal with.** `makeInput` is 39 lines (limit 25); only two tests and no
binding-mismatch or daemon-side cases.

**How to deal with it.** In the single authorized file
`tests/stage-readiness-repair.test.ts`, move fixtures to module-level constants
so `makeInput` is ≤25 lines with exactly two helpers; add the literal-oracle
binding/refusal cases and the daemon-side cases listed in design B7. Test edits
require the explicit named authorization under `GW-DOC-AGENT-OPERATING-RULES`
(engineering and targeted testing, item 1); no other test file and no whole-suite
run.

**Acceptance proof.** File ≤150 lines, each function ≤25 lines, ≤2 helpers,
literal oracle per case; `bun test tests/stage-readiness-repair.test.ts` passes.

**Proof routing (design B13, resolved).** Daemon-side effects are not unit-tested
here: a `CoordinatorRuntime` fixture cannot fit the bounded file. T6 proves the
pure-core cases only; T8's deployment smoke asserts the daemon-side receipt,
conformance, ArtifactRef, dependency and no-write effects on the new build. No
test rule is relaxed and no third helper or new test file is added.

### T7 — Bounded verification

**How to deal with it.** Run only these commands and record exact results and
exit codes: `bun run format:check`, `bun run lint`, `bunx tsc --noEmit`,
`bun test tests/stage-readiness-repair.test.ts`.

**Acceptance proof.** All four exit 0; no whole suite, no new test harness.

### T8 — Deployment and accessibility smoke (B6, B10)

**What to deal with.** Health reports `0.5.0`; daemon PID 21555 predates
edits; installed sources and both `dist/assets` trees have no repair strings;
target signoff-package returns 401.

**How to deal with it.** Execute the four B6 steps exactly: copy modified
`src/**`/`ui/src/**` into `~/.local/share/pontivus-order/app`; rebuild in both
places with `node node_modules/vite/bin/vite.js build`; restart daemon and prove
`/api/health` reports `0.6.0`; with a browser session prove
`/api/work-items/3c02cce5-…/signoff-package` is 200 on the new build. On that
same new build exercise **Accept** end to end and record: exactly one
`READINESS_REPAIR_RECORDED` with both ids and non-empty repair evidence, one new
ArtifactRef with the old one unchanged, dependency edges, repair-bound
`CONFORMANCE_PASSED` consumed with no owning-stage Run, recomputed package hash
and `signoff-package` 200. Exercise **Reject** and record a new proposal on the
same R3 Run with no write. Then run the manual a11y smoke (labels, name,
aria-live, focus-visible, hover, keyboard submit, reduced-motion, dialog focus)
and record results. No second checkout or worktree.

**Acceptance proof.** Exact outputs recorded; health `0.6.0`; signoff-package
200 on the new build; built chunk contains `submitReadinessRepair` and the
exact-proposal notice; Accept/Reject smoke records every daemon-side effect above;
a11y smoke results recorded.

### T9 — Guard-field CAS completeness (B11, with T4 and before T6)

**What to deal with.** `expectedApprovalId` is declared in
`ReadinessRepairCommandSchema` (`src/core/contracts.ts:1617`) and sourced in
design §2.4, but `submitReadinessRepairUnlocked`
(`src/daemon/stage-settlement.ts:546-585`) never checks it. A stale or foreign
approval identity is currently admitted.

**How to deal with it.** Require `expectedApprovalId === null` at `R3` and a
non-null id matching the current Approval at `AWAITING_SIGNOFF`, before any
effect. Keep all existing guard checks unchanged.

**Acceptance proof.** Stale, foreign and missing approval ids refused with no
write; exact current approval id admitted; `bunx tsc --noEmit` clean.

### T10 — Preservation recheck (B12, across T2/T4/T6)

**What to deal with.** `humanAcceptedStageArtifact` last-receipt-wins with
current-byte proof (`src/daemon/authority.ts:617-645`), the guarded write/new
ArtifactRef/dependency edges (`src/daemon/artifact-commands.ts:245-391`,
`src/daemon/stage-settlement.ts:622-624`) and the recomputed package hash
(`src/daemon/stage-settlement.ts:565-569`) are already correct but sit in files
rewritten by T2/T4.

**How to deal with it.** Re-check after each rewrite that those behaviors are
unchanged: repair receipt selects the new owning-stage ArtifactRef only with
matching current bytes; distinct postimage under the exact-hash guard;
dependency edges stored; no Approval or historical ArtifactRef mutated; package
hash recomputed from the repaired closure. No parallel representation.

**Acceptance proof.** Behavior unchanged after T2/T4; package hash recomputed
from the repaired closure; no signed member rewritten; daemon-side cases (once
B13 is resolved) and the T8 signoff-package 200 check confirm it.

## End-to-end acceptance

R3 findings visible read-only → operator replies in stage chat → reply is exact
human consent event (`requestEventId` = proposal id) → R3 emits exact proposal
for the named artifact and operator confirms in chat → daemon applies §11.2
repair without owning-stage rerun → conformance and package identity rebound →
operator accepts or Returns only if explicitly chosen → sign-off package
validates (the final `POST` sign-off remains a separate mandatory operator
action, not a task in this set).

Every arrow above is closed by the corresponding §3 **Acceptance proof** in
`solution-design.md`; a step with no proof remains unverified and blocks
completion.

## Non-goals

- No early ref validation at PLAN authoring (separate work).
- No unauthorized `order` project cleanup in this change (separate operator decision).
- No new tests beyond the one named file; no whole-suite run.
- No push, PR or independent review in this task set.
- No code changes made by this documentation task set; it only makes the
  design and its tasks complete and actionable.

```order-tasks
{
  "version": 1,
  "tasks": [
    {
      "id": "T0",
      "objective": "Apply and verify the operator-authorized readiness repair so the R3 finding names the exact upstream artifact, the human chat reply is the only consent, the daemon writes one new ArtifactRef under the exact current-hash guard, the repair receipt is consumed as conformance evidence, and the sign-off package is recomputed without an owning-stage rerun.",
      "dependsOn": [],
      "scope": [
        "src/core/**",
        "src/daemon/**",
        "ui/src/**",
        "tests/stage-readiness-repair.test.ts",
        "docs/order/work-items/work_3c02cce5-8623-4e50-8294-7357d69c2e2a/**"
      ],
      "exclusions": [],
      "acceptanceRefs": ["GW-DOC-CANONICAL-CONTRACTS", "GW-DOC-VALIDATION-STANDARD"],
      "changeSurface": [],
      "gateIds": [],
      "authorityRefs": ["GW-DOC-CANONICAL-CONTRACTS", "GW-DOC-TECHNICAL-ARCHITECTURE"],
      "concernIds": []
    }
  ]
}
```
