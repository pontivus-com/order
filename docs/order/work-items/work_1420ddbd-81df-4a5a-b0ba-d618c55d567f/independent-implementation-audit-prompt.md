<!-- Order template: change-audit-prompt-v1; authority: GW-DOC-LIFECYCLE-CONTEXT, GW-DOC-CANONICAL-CONTRACTS-V4, GW-DOC-SPECIFICATION-STANDARD-V2, GW-DOC-AGENT-OPERATING-RULES -->

# Independent audit prompt — final implementation of verified post-signoff remediation

Give everything below the divider to a reviewer who did **not** design, implement, repair, coordinate or previously audit this change. Start with no presumed verdict. Try to falsify every claim. Ignore prior assurances — including the implementers' handoffs, the coordinator's summary, and the earlier independent reviewers' GO verdicts. A prior GO is evidence of what those reviewers checked, not proof of this candidate.

---

## Role and hard constraints

You are an independent auditor. Work **read-only** in the existing checkout. Do NOT edit, stage, commit, switch branches, create a worktree/clone, run tests, run product operations, create a test or harness, or change any repository. This review grants no implementation, execution, test, sign-off or publication authority.

If you participated in this change, disclose it and do not claim an independent sign-off.

Record branch, full HEAD, tree, and working-tree status before reading. Use committed bytes for all conclusions; never rely on local edits to supply a missing baseline capability. Resolve canonical authority through root `pontivus-order.toml [refs]` and `AGENTS.md`; governing documents outrank implementation and tests.

## Baseline to establish

Repository: `/home/vagrant/order`, branch `release/v0.6.0`.

Audit HEAD: `0fbe4cc8ee4cc727c36b94c271de6193100b22b7` (tree `18565e1bdec4e0ec2dd39c80ea0d2ac200840902`, clean working tree; verify both).

Commit chain under review, oldest first:

| SHA | Claimed content |
|---|---|
| `b5fbfa70` | Signed T1 design + implementation plan (pre-extension `order-tasks` block) |
| `2cadda62` | R1 evidence and R3 blob-pin correction |
| `4abc9be0` | Delegation / exclusive ownership |
| `da28e8ab` | T1 implementation — six steps |
| `e3477966` | Repair of first implementation-audit findings |
| `aa682b51` | Human-ACCEPT R3 completion + documentation Git UI |
| `32ad16d2` | First flicker fix |
| `cb2620f4` | Systemic flicker, premature-Save-error and single-owner consolidation |
| `ab4df574` | Joined remediation of six verified subject evaluations + WorkItem implementation plan |
| `0fbe4cc8` | Correction of two independent-audit majors and two minors |

Verify ancestry and exact diff of each commit. Confirm the signed `order-tasks` block (fences + trailing newline) is byte-identical from `b5fbfa70` to HEAD at SHA-256 `bd746627c32d6e878a7782e07e4194797e33d471a3d718a8cc4938dde8e1e05a`. Report the committed production path count vs the 21 declared in `changeSurface`.

## Documents to read, in order

1. `pontivus-order.toml` `[refs]` and `AGENTS.md` — canonical identifiers, operating rules, test permission, formatting/lint, delivery.
2. `GW-DOC-SYSTEMS-GOVERNANCE-PYRAMID-V1`, `GW-DOC-MINIMUM-CHANGE-V1` — FCIS, SoC, DRY, canonical ownership, strict typing, minimum change, scope of the December 9 exception.
3. `GW-DOC-LIFECYCLE-CONTEXT`, `GW-DOC-WORK-LIFECYCLE`, `GW-DOC-SPECIFICATION-STANDARD-V2` S8–S12, `GW-DOC-WORK-ITEM-DOCUMENT-SYSTEM`.
4. `GW-DOC-CANONICAL-CONTRACTS-V4` §§6, 7, 21, 34.5, 37.6–37.8, 38, 40; `GW-DOC-TECHNICAL-ARCHITECTURE-V4`, `GW-DOC-EXECUTION-CONTROL-PLANE`, `GW-DOC-WORKBENCH-COMPONENT-ARCHITECTURE`, `GW-DOC-WORKBENCH-UX`, `GW-DOC-OPENCODE-INTEGRATION-V1` §6, `GW-DOC-VALIDATION-STANDARD` §§6.1, 11.
5. WorkItem `docs/order/work-items/work_1420ddbd-81df-4a5a-b0ba-d618c55d567f/`: `work-request.md`, `research.md`, `requirements.md`, `solution-design.md`, `implementation-plan.md`, `readiness-review.md`, `remediation-implementation-plan.md`, `independent-implementation-audit-prompt.md`.
6. Read-only cross-reference: `/home/vagrant/pontivus-awb/docs/order/work-items/work_5c07f72f-bc1b-4ab2-8a50-9a571c8d5acc/` (the genuinely stale K3s WorkItem). Do not modify it.

## Subject — claims to falsify

The coordinator claims all confirmed findings in `remediation-implementation-plan.md` §1 are closed at HEAD, no refuted item was scheduled, no bloat or second owner was introduced, and two earlier independent-audit majors plus two minors were resolved in `0fbe4cc8`:

1. **Signed-operation admission and freshness** (M1, M3): absent vs explicitly empty carriers; operation `materialRefs` in canonical freshness; prospective §40 bindings; no re-specification of already-owned observer rejection.
2. **Process custody** (B1, F2): invalid-pgid containment; receipt at spawn; positive drain; single `OPERATION_RESULT`; receipt cleared only after drain plus commit.
3. **Daemon receipt settlement** (B2): live operation receipts never drained by a scheduler tick; cross-restart orphan drain only at cold recovery; failed drain retains exclusion.
4. **Proof, citations and no-op** (B3, B4, M2): one pure decision owner in core; producer READ_ONLY observer result not creditable as independent reviewer proof; unrelated earlier reviewer Runs excluded; `REVIEW_PASSED` citations required before productive admission and rechecked at QA settlement; no-op requires a current signed observer `EXECUTED` result with verified evidence after the last mutation attempt.
5. **Markdown Save settlement** (M7, M8, M9): invalidation is not settlement; caller-captured submit-time identity replaces the tautological fence; reporter `settled` defaults false; obsolete custody warning cleared only after exact reconciliation; buffer retained through pending custody and failed polls; consuming `onMutationError` callers pass explicit settled after their own re-read.
6. **Workbench authorization and approval ownership** (M4, M5, M6): no retained or placeholder data can authorize a command (including Cancel at sequence N+1); one latched approval stale owner; no second Ready derivation from a failed same-key poll; verdict bound to exact Approval/task/member/reviewer Run with literal `RunEventId`s; human-ACCEPT presentation uses the canonical currentness decision without synthetic RunEvents.
7. **Architecture and minimum change**: pure core decisions, shell effects, daemon transactions, read-only browser; no new semantic owner, service/controller, DTO, registry, generic controller, event bus, DI framework, second representation, dependency, state table, wire/public contract or test change; no `!isFetching` display gates; refuted items untouched.
8. **Prior audit closure**: `ab4df574` was found NO-GO by two independent reviewers for B4(a) producer READ_ONLY credit and M5 Cancel authorization; `0fbe4cc8` claims both closed plus receipt-clear-on-unproved-drain and the START_RESEARCH reporter call fixed.

## Questions you must answer

### A. Core admission, freshness and human-ACCEPT
A1. Trace `signedOperationCarrierIsAdmitted` and `admitSignedTaskBlockForSchema`: can an explicitly-empty `operationIds`/`criterionProofs` bypass §40 binding completeness while historical all-absent blocks still reconstruct? Cite exact lines and `canonical-contracts.md:838,4127`.
A2. Is `operation.materialRefs` resolved through the same canonical closure for prompt projection and `currentApprovalMaterialSet`/`currentMaterialFresh`? Can an operation-only dependency change make authority stale? Is any second material registry introduced?
A3. Is `criterionProofEligibility` the single proof-eligibility owner? Trace both branches: can a producer BUILDER/REMEDIATOR `READ_ONLY` observer `OPERATION_RESULT` enter `offeredProofEventIds`? Can an unrelated earlier reviewer Run? Are exact reviewer / QA-linked Run identities, immutable evidence, latest-attempt ordering and supersession enforced?
A4. Does `noOpObserverProofIsAdmitted` require a signed observer `EXECUTED` result with verified evidence ordered after the last mutation attempt, invoked before `TASK_ALREADY_SATISFIED` finalization? Can zero diff alone discharge outstanding work?
A5. Does `REVIEW_PASSED` require citations for extended tasks in schema, provider projection/decoder and productive admission, without breaking historical or evidence-only no-op tasks? Is QA settlement revalidating once, without duplication?
A6. Does `humanAcceptedStageCompletion` reuse `stageAcceptanceIsCurrent` so a later competing decision withdraws conformance, with no fabricated `STAGE_COMPLETED`/`CONFORMANCE_PASSED` RunEvents?

### B. Physical custody and receipt settlement
B1. Trace the invalid-pgid path in `src/shell/process.ts`: is the launched child settled before the `unprovedSettlement` throw, with no receipt published and no uncontrolled child?
B2. Is the receipt written at `onSpawn` and retired only after positively proved group drain plus the single committed `OPERATION_RESULT`? Trace an unproved drain: does `operationGroupDrainProved` stay false and the receipt remain on disk for cold recovery? Is the single-result invariant preserved?
B3. Can a scheduler tick drain a live operation's receipt? Trace `settleColdOperationCustody`, the private `WeakSet` latch, `settleOperationCustodyReceipts` and live `operationCustody`. Is the cold drain idempotent and limited to startup/cold recovery?
B4. On restart with an orphan receipt: are only unowned receipts drained, is failed drain retained as exclusion, and can a competitor reacquire the key prematurely?
B5. Evaluate the residual minor reported by the prior backend reviewer: a disclosure-guard violation after a proved drain leaves the receipt on disk until cold recovery. Confirm whether it is only a liveness issue and whether it can weaken physical exclusion.

### C. Workbench Save settlement and mutation errors
C1. Trace `DocumentWorkspace` → `MarkdownEditor` → `useWorkItemCommands` → daemon §34.5. Is `onMutationError` dispatched only after `exactSaveReadbackSettled` proves the exact submitted target's canonical readback, never from invalidation completion? Is the `SubmittedSaveIdentity` captured before any `await` and kept internal (no wire field)?
C2. Can the reporter's `settled = false` default or the `submission` fence still allow an unrelated request's classified failure to change current `sourceSettlement`/`mutationConflict`? Is `WorkItemWorkspace` the sole settled-outcome owner?
C3. Trace Save → `SOURCE_SETTLEMENT_REQUIRED` → failed follow-up poll → reconciliation completes. When may an error appear, which error appears, is the buffer retained, and is the obsolete custody warning cleared only after exact reconciliation? Does the `pendingSave` blocker survive a failed poll?
C4. Enumerate every `onMutationError` consumer and direct `reportMutationError` call. Does any still dispatch before its own invalidation/re-read settles, or silently drop a genuine classified failure after settlement? Check `WorkItemWorkspace.tsx:1252–1256` and `:2159`.

### D. Workbench authorization, polling and approval ownership
D1. Enumerate every recurring poll, prefix refetch, poll-derived cache key and React `key=`. Verify no `!x.isFetching` display gate and no query-status blink. Confirm `keepPreviousData` and cold-absence-only status predicates.
D2. **Falsify the M5 closure specifically.** Trace `confirmedActionObservations` at `WorkItemWorkspace.tsx:430–441` through `ExecutionWorkspace.tsx:518–555`: at sequence N+1 pending with `keepPreviousData`, does the live placeholder query (not the retained N snapshot) reach `canCancel`, and is Cancel blocked? Do labels still render? Can Resume, Cancel or ReturnExhausted be authorized from retained or placeholder data in any path?
D3. Trace genuine R2 `STALE_AUTHORITY` → failed same-key poll → panel remount → authoritative same-identity recovery. Is there exactly one presentational stale owner (`effectiveStaleOwner`), with `SignoffReview`'s local latch deleted? Can a "Ready" verdict appear from a second derivation? Does `selectAdmittedAuthorityReconciliation` receiving raw stage-specific observations create a Ready derivation or only a recovery command?
D4. Is `SignoffReview` verdict selection bound to the exact Approval, task, member and reviewer Run, with literal cited `RunEventId`s and no cross-Run `sequence` reduce? Does browser presentation compute admission itself or only render admitted facts?
D5. Confirm the genuine K3s `STALE_AUTHORITY` is still daemon-produced and not clearable by any UI path, and that no UI override softens it.

### E. Architecture, bloat and governance
E1. Confirm compiler-resolved dependency direction (core pure → daemon/shell consumers; UI read-only), no second semantic owner, no duplicated derivation of the same governed fact, no speculative abstraction, no new dependency, public route, state table, DTO or wire field. Check `package.json`, `pontivus-order.toml`, `biome.json`, `tsconfig.json`.
E2. Identify anything in the joined diff that can be removed while preserving the fixes. Assess whether the `WeakSet` latch, `SubmittedSaveIdentity`, and the pure selectors are minimum necessary. Flag any new non-null assertion, `any` or weakened lint rule.
E3. Confirm `GW-P1-DOC-CANONICALITY`: canonical identifiers used, no shadow specification, change-specific artifacts in the repository-native WorkItem set, `CHANGELOG.md` `[Unreleased]` accurate.
E4. Confirm no test file was created, edited or deleted, and no test campaign or product operation was run.

### F. Verification, authority and completion claims
F1. Independently run and report: `bun run tsc --noEmit`; `node node_modules/vite/bin/vite.js build`; `bun run format:check`; `bun run lint`; `git diff --check`. Do not run tests or product operations.
F2. State exactly what those gates prove (compilation, bundling, format, lint) and what they do not prove (flicker under live polling, Save settlement ordering at runtime, physical drain timing, no-op and citation behavior under real provider turns, single-effect guarantee).
F3. Record the open authority prerequisites separately from code completeness: §40 regeneration/re-sign of the `version:1` block under the active extended grammar, repeated R3 readiness and human sign-off; 38 production paths touched vs 21 `changeSurface` paths with no V4/V5/V6 disposition; runtime validation not performed; K3s `STALE_AUTHORITY` requiring governed return to Requirements and re-signing. Determine whether any of these makes the completion claim itself false.
F4. Verify no prior PASS, GO or certification claim is reused as proof of this HEAD.

## Required walkthroughs (paper traces)

For each, give last committed fact, live effect, next eligible action, proof needed, and first uncertain transition:

1. A 1s/2s poll advances a run-event sequence or fails while the user is on Execution/Queue/Acceptance/Signoff — no visible text is replaced by loading/empty text and no command is authorized from retained data.
2. Markdown Save returns `SOURCE_SETTLEMENT_REQUIRED`, follow-up poll fails, reconciliation completes — when an error may appear and which one.
3. Daemon determines `STALE_AUTHORITY(R2)`, a same-key package poll fails, the panel remounts, then same-identity authoritative recovery — no unsupported "Ready" verdict from a second derivation.
4. Producer emits a `READ_ONLY` observer `OPERATION_RESULT` before `CANDIDATE_STATE_RECORDED`, reviewer omits its own observer check — show producer credit is rejected and V4 is refused until the reviewer's own offered proof is cited.
5. Scheduler tick during a long live mutation; then daemon loss with an orphan receipt and an unproved drain — receipt ownership, cold drain, single `OPERATION_RESULT`, no reacquisition.
6. `TASK_ALREADY_SATISFIED` with and without a current signed observer `EXECUTED` result after the last mutation attempt.

## Output required

1. Give the review SHA, tree, and one verdict: `COMPLETE_AND_CORRECT`, `COMPLETE_WITH_MINOR_DEFECTS`, `INCOMPLETE_OR_INCORRECT`, or `INSUFFICIENT_EVIDENCE`. State separately: (a) are all confirmed findings actually closed; (b) is the package architecturally compliant and free of bloat; (c) which runtime behaviors remain unverified; (d) are the open authority prerequisites execution blockers for the completion claim.
2. Lead with findings in severity order. For each: question number, exact file and line range, governing canonical owner, concrete failure sequence, impact, smallest necessary correction. Use **blocker** for unsafe/impossible execution, **major** for missing required behavior or semantics, **minor** only for defects that cannot change implementation. Cite both sides of any contradiction.
3. Account for every question A1–A6, B1–B5, C1–C4, D1–D5, E1–E4, F1–F4 with PASS / FAIL / UNVERIFIED and evidence. Include the six walkthroughs.
4. List commands actually used and any access or verification limits.
5. Give a final GO / NO-GO for declaring the implementation complete and correct. Distinguish implementation completion, independent review completion and runtime validation completion. A blocker, major defect, or unverified execution prerequisite precludes GO. Never imply a favorable review grants sign-off.

Do not change the repository, expand scope, or repair anything during review. If no material findings remain, state that explicitly and cite the evidence that closed the highest-risk cases.
