<!-- Order template: change-plan-v2; authority: GW-DOC-SPECIFICATION-STANDARD-V2, GW-DOC-CANONICAL-CONTRACTS-V4, GW-DOC-LIFECYCLE-CONTEXT, GW-DOC-WORK-ITEM-DOCUMENT-SYSTEM, GW-DOC-AGENT-OPERATING-RULES -->

# Implementation plan — verified findings from the post-signoff remediation review

Baseline: `release/v0.6.0` at `cb2620f4b991503b29cfabcf56b26ce08ece754b`, working tree clean. WorkItem `work_1420ddbd-81df-4a5a-b0ba-d618c55d567f`.

This plan records the disposition of six independent read-only subject evaluations of the original remediation backlog. It **grants no execution, test, signing or publication authority**. Execution is gated by T0; every downstream task is conditional on T0's authority decision. It does not replace the signed [implementation plan](implementation-plan.md), whose `order-tasks` block remains byte-identical at SHA-256 `bd746627c32d6e878a7782e07e4194797e33d471a3d718a8cc4938dde8e1e05a` from `b5fbfa70` to HEAD. No finding below was accepted on a prior assurance; each is a source-level conclusion at the pinned HEAD.

## 1. Verification reconciliation

| Finding | Evaluator disposition | Action |
|---|---|---|
| Signed task block mutated | REFUTED — byte-identical at both revisions | none |
| §40 / extended grammar unsignable block | CONFIRMED — grammar active in production source; block is `version:1` with no `operationIds`/`criterionProofs` | T0 |
| Forecast variance | CONFIRMED — 38 production paths touched vs 21 declared; no V4/V5/V6 disposition | T0 |
| December 9 scoped exception | CONFIRMED narrow — does not cover this WorkItem | T0 |
| M1 absent vs empty carrier; operation `materialRefs` not in freshness | CONFIRMED | T1 |
| M3 grandfathering / prospective sign-off | CONFIRMED; observer-rejection clause REFUTED (already in `core/execution.ts:753–784`) | T1, no re-specification of observer logic |
| Unjustified non-null assertions | REFUTED — examined assertions are guarded | none |
| Human-ACCEPT currentness gap | CONFIRMED; pure-core decision already exists and is consumed, so no second implementation | T1 + T6 |
| B1 spawn-to-receipt gap and invalid-pgid throw outside drain | CONFIRMED | T2 |
| B2 as stated (drain/exclusion absent) | REFUTED; **new defect**: every-tick unconditional receipt drain can kill a live operation | T3 |
| F2 receipt at spawn / single result | CONFIRMED required, partially implemented; zero-width fence BLOCKED_TECHNICAL | T2 + T3 + T0 decision |
| B3 no-op without observer desired-state proof | CONFIRMED | T1 (pure) + T3 (integration) |
| B4 producer READ_ONLY and unrelated earlier reviewer credit | CONFIRMED; superseded/unoffered/duplicate/missing clauses REFUTED (already enforced) | T4 |
| M2(a) `REVIEW_PASSED` before citations | CONFIRMED; (b) QA revalidation missing REFUTED | T1 (schema) + T3 + T4 |
| Prior repair: proof identities, format-repair leakage | CONFIRMED preserved | none |
| M7 invalidation treated as settlement; tautological identity fence | CONFIRMED | T5 |
| M8 obsolete custody warning, hidden conflict, fragile pending-save | CONFIRMED; failed-poll outcome UNVERIFIED at runtime | T5 + T6 |
| M9 reporter default `settled=true` | CONFIRMED; documentation-Git reset clause REFUTED | T5 + T6 |
| M10 remaining flicker | REFUTED — stable keys, `keepPreviousData`, cold-absence gates present | none |
| M5 retained eligibility authorizes Resume/Cancel/ReturnExhausted | CONFIRMED | T6 |
| M6 competing approval-currentness derivations | CONFIRMED; a failed same-key poll can produce a "Ready" verdict | T6 |
| M4 cross-Run `sequence` reduce for citation verdict | CONFIRMED | T6 |

No work is authorized for any REFUTED item. Adding a second implementation for an already-owned decision is a DRY and canonical-ownership violation under `GW-DOC-SYSTEMS-GOVERNANCE-PYRAMID-V1`.

## 2. T0 — Authority and scope gate (integration coordinator)

**Local remediation** proceeds by explicit operator direction under §8. The follow-up starts at `134e1d366321220aa2e8834d3be71a2a91ea5bd8` on `release/v0.6.0`. The original allocation in §4 records the first wave. For the follow-up, the material owner also handles human acceptance, the custody owner handles startup and settings handoff, and the stage feedback owner removes the daemon dependency cycle.

**Governed execution remains BLOCKED_AUTHORITY.** Preserve the historical block. A new execution needs a regenerated PLAN with §40 bindings, fresh R3 and human sign-off under `GW-DOC-SPECIFICATION-STANDARD-V2` S8–S12 and `GW-DOC-LIFECYCLE-CONTEXT`. Resolve execution-control prerequisites separately under `GW-DOC-CANONICAL-CONTRACTS-V4` §37.8. No test, runtime validation or publication authority follows from local remediation.

The cumulative production diff from the parent of `b5fbfa70` covers 47 paths including the 21 forecast in T1. The following 26 additional paths explain the work for review under `GW-DOC-CANONICAL-CONTRACTS-V4` §§7 and 37.7. V4/V5/V6 evidence remains outstanding. Human acceptance, document Git, Save and polling behavior require explicit scope in the applicable plan. Directory membership alone cannot admit them as physical decomposition.

| Directory | Additional paths | Reason |
|---|---|---|
| `src/core` | `authority-selection.ts`, `governance.ts` | Select operation inputs from the signed closure. Compare material once for freshness, routing and the Approval explanation. |
| `src/core` | `stage-admission.ts`, `workflow-observation.ts` | Resolve current human consent for observation. The latter also owns no-op observer proof. |
| `src/daemon` | `authority.ts`, `stage-feedback.ts` | Collect selected dependencies and consume the accepted artifact. Read repair evidence through the existing SQLite reader to avoid an authority import cycle. |
| `src/daemon` | `provider-invocation.ts` | Bind format correction to the original attempt. |
| `src/daemon` | `server.ts`, `settings.ts` | Adopt exclusions at cold startup and preserve them on runtime replacement. |
| `src/shell` | `opencode-turn.ts`, `opencode.ts` | Restrict repair turns and await process containment. |
| `src/shell` | `operation-receipts.ts`, `file-write.ts` | Separate receipt I/O from process management to break the shell import cycle. Identify interrupted temporary writes at their existing file owner. |
| `ui/src` | `AcceptanceWorkspace.tsx`, `ActivityWorkspace.tsx`, `ProposalReview.tsx`, `ReadinessWorkspace.tsx` | Keep evidence visible during refresh, present admitted decisions and report settled failures. |
| `ui/src` | `DocumentWorkspace.tsx`, `MarkdownEditor.tsx`, `useWorkItemCommands.ts` | Carry the submitted target through Save and retain the draft during reconciliation. |
| `ui/src` | `WorkItemWorkspace.tsx`, `useWorkItemObservation.ts`, `query-keys.ts` | Separate retained presentation from current authority and own Save outcomes. |
| `ui/src` | `WorkItemContext.tsx`, `WorkItemQueue.tsx`, `documentation-git.tsx` | Preserve queue context and counts on refresh and clear obsolete Git errors. |

Historical plans without operation selections keep their gate inputs. Selected operation inputs enter the signed context and can change its hash. Missing evidence requires renewed authority. Human ACCEPT uses the WorkItem decision and its target without a new marker or synthetic RunEvent.

## 3. Confirmed solution designs

### T1 — Core admission, freshness and proof decisions (Agent A)

Preserve historical absence and apply §40 to present carriers, including `[]`. Collect selected operation inputs at PLAN and R3 and verify their signed membership so dependency drift makes authority stale. Use the pure proof selectors for exact reviewer and candidate attribution, verified evidence, attempt ordering and no-op observer results. Require criterion citations in `REVIEW_PASSED` for extended tasks. Resolve current WorkItem decisions once in core for both daemon and browser. Retain `stageAcceptanceIsCurrent` for historical RunEvent decisions under `GW-DOC-CANONICAL-CONTRACTS-V4` §11. Do not require a historical provider event for a direct human decision.

### T2 — Physical process custody (Agent B)

Move `startManagedProcess` inside the drain-covered `try`, or drain explicitly on the invalid-pgid throw at `src/shell/process.ts:154–156`, so every post-spawn failure terminates the group identically. Preserve positive drain (`processGroupExists === false` after SIGTERM→5s→SIGKILL→5s), `PROCESS_SETTLEMENT_UNPROVED` propagation, disposable-copy isolation, output-path disclosure checks and the deny-all format-repair projection unchanged.

### T3 — Daemon ownership, settlement and integration (integration coordinator)

Use the existing §21 predecessor settlement proof before adopting cold receipts. Never signal a saved numeric group ID. Keep live custody with the invoking drive. Retire abandoned requests with their Run and release the effect key only after physical settlement and the single committed `OPERATION_RESULT`. Gate productive `REVIEW_PASSED` and reviewer prompt projection on the T1 decision. Require the T1 no-op observer proof before finalizing `TASK_ALREADY_SATISFIED`. Preserve COORDINATOR_INTERRUPTED separation, explicit Cancel fence and daemon authority recheck.

### T4 — Proof and QA settlement consolidation (Agent C)

Delete duplicate lineage construction in `candidate-proof.ts`; consume the T1 pure decision at reviewer prompt, verdict admission, candidate verification and QA settlement exactly once. Remove producer READ_ONLY and unrelated-earlier-reviewer credit. Retain all citation rejection rules, the no-op evidence-only branch and the settlement-time recheck after deduplication.

### T5 — Exact Markdown Save settlement (Agent E)

Redefine reporter `settled` as "exact submitted request's canonical readback proved", never as invalidation completion. Replace the tautological tuple with caller-captured submit-time facts (project, WorkItem, exact target material/role/path, submitted base digest, write fence, attempt id) kept internal — no wire field, no second public request contract. Keep `WorkItemWorkspace` the sole owner of `sourceSettlement`/`mutationConflict`. Clear obsolete custody warnings only after exact reconciliation; preserve the submitted buffer through unresolved custody and across failed polls; keep generic terminal failure gated on settled and not custody-pending. Drop the documentation-Git reset change (already correct); no `http.ts` or schema change.

### T6 — Workbench authorization and approval ownership (Agent D)

Extend the existing `WorkItemWorkspace` single current-action owner into one presentational stale owner that latches `STALE_AUTHORITY` across failed same-key polls and resets only on authoritative recovery or genuine package-identity replacement; feed normalized currentness, banner, readiness, recovery and the `SignoffReview` prop from that one owner. Delete `SignoffReview`'s local latch. Replace its cross-Run `sequence` reduce with Approval/task/member-bound verdict selection, keeping literal `RunEventId`s from that verdict. Add `!isPlaceholderData` to `ExecutionWorkspace` `admitted`/`canCancel`/`canReturnExhausted`. Widen consuming `onMutationError` props to `(error, settled?: boolean)` and dispatch only after re-read settles. Do not add a new presentation-owner abstraction; no changes to `query-keys.ts`, `app.tsx`, `WorkItemContext.tsx`, `WorkItemQueue.tsx` or `run-event-presentation.ts`.

### T7 — Integration and gates (coordinator)

Audit the complete joined diff against the pinned baseline; check compiler-resolved dependency direction and effect ownership; remove duplicated decisions and unnecessary retained state; verify no new DTO, service, controller, event bus, facade or speculative abstraction; reconcile every changed path to its task and forecast; keep no test changes. Five gates: `bun run tsc --noEmit`, `node node_modules/vite/bin/vite.js build`, `bun run format:check`, `bun run lint`, `git diff --check`. Stage and commit one audited change set on `release/v0.6.0`; no force push, no master.

### T8 — Independent reassessment (Reviewers F and G)

Read-only, fresh-context, no involvement in design or implementation. F falsifies backend custody, single-result, cancel, proof and architecture; G falsifies Workbench authorization, stale ownership, citation attribution and Save settlement. Both assess the exact final candidate. Findings go to the coordinator; reviewers never repair what they judge.

## 4. Exclusive path allocation (revised by the evaluators)

| Task | Owner | Exclusive paths |
|---|---|---|
| T0, T3, T7 | Integration coordinator | `src/daemon/coordinator.ts`, `runtime.ts`, `authority.ts`, `approval-authority.ts`, `execution-turn.ts`, `execution-settlement.ts`, `execution-actions.ts`, `validation.ts`, `run-control.ts` |
| T1 | Agent A | `src/core/execution.ts`, `authority-selection.ts`, `contracts.ts`, `provider-contract.ts`, `stage-admission.ts`, `workflow-observation.ts` |
| T2 | Agent B | `src/shell/process.ts` (candidate-workspace.ts and opencode-turn.ts unchanged) |
| T4 | Agent C | `src/daemon/candidate-proof.ts`, `qa-settlement.ts` |
| T5 | Agent E | `ui/src/useWorkItemCommands.ts`, `DocumentWorkspace.tsx`, `MarkdownEditor.tsx` (conditional `query-keys.ts`) |
| T6 | Agent D | `ui/src/WorkItemWorkspace.tsx`, `SignoffReview.tsx`, `ExecutionWorkspace.tsx`, `ActivityWorkspace.tsx`, `AcceptanceWorkspace.tsx`, `ProposalReview.tsx`, `ReadinessWorkspace.tsx` |

Agent E must not edit `WorkItemWorkspace.tsx`; Agent D owns it. Agent E and D agree the reporter contract before either changes a caller. `src/shell/runtime.ts` §21 custody is already correct and must not be touched.

## 5. Waves

| Wave | Coordinator | Specialist 1 | Specialist 2 |
|---|---|---|---|
| 0 | T0 authority gate — all other work blocked | — | — |
| 1 | T3 analysis | A — T1 | B — T2, E — T5 |
| 2 | T3 integration | C — T4 | D — T6 |
| 3 | T7 joined integration and gates | — | — |
| 4 | Freeze candidate | F — backend audit | G — Workbench audit |
| 5 | Close confirmed findings with original owners | — | — |
| 6 | T8 reassessment of exact final candidate | F | G |

Writers awaiting a handoff may do focused read-only analysis but must not implement against an unresolved semantic boundary.

## 6. Handoff contract

Every specialist returns: TASK · BASELINE HEAD · EXCLUSIVE PATHS GRANTED · CHANGED PATHS · SEMANTIC OWNERS AFFECTED · DECISIONS REUSED · DUPLICATED LOGIC REMOVED · FINDINGS ADDRESSED · SOURCE EVIDENCE BY FILE:LINE · DEPENDENCY HANDOFF · REQUIRED COORDINATOR INTEGRATION · CHECKS ACTUALLY PERFORMED · UNVERIFIED BEHAVIOR · REMAINING BLOCKERS · FORECAST VARIANCE · STATUS (`IMPLEMENTED_PENDING_INTEGRATION` / `BLOCKED_AUTHORITY` / `BLOCKED_TECHNICAL` / `INCOMPLETE`). No specialist self-declares independent approval or production readiness.

Key handoffs: A→C the single decision and exact proof identities; A→D no new RunEvent synthesis and the human-ACCEPT currentness owner; B→coordinator physical lifecycle, failure propagation and retirement conditions; C→D the admitted decision for read-only citation display; E→D the reporter settlement contract and exact identity capture; D→coordinator the consolidated stale-owner change in one coherent change.

## 7. Completion gate

Three outcomes stay separate: implementation complete, independent review complete, runtime validation complete. NO-GO while any blocker or major remains, physical exclusion is unproved, retained data can authorize a command, approval currentness has two derivations, Markdown custody is presented as a final outcome, forecast proof is missing, reviewers assessed an earlier candidate, or runtime certification is claimed without evidence. The gates prove compilation, bundling, format and lint — not flicker under live polling, Save settlement ordering, recovery, no-op gating, citation lineage or single-effect behavior.

The genuine K3s `STALE_AUTHORITY` is not a code defect and no UI change clears it; it requires the governed return to Requirements, revalidation, fresh R3 and re-signing. No runtime validation was authorized or performed in this review.

## 8. Coordinator sub-agent and token-efficient parallel execution

A dedicated, persistent coordinator sub-agent is the sole integration authority for T0–T7. It executes this confirmed plan; it does not redesign it. The parent agent retains user-facing reporting and the authority decision that only a human can make.

**Mandate.** Pin the baseline; resolve authorities through `pontivus-order.toml [refs]` and `AGENTS.md`; hold the T0 gate until resolved; allocate exclusive paths; dispatch specialists with focused briefs; collect the 16-field handoffs; reconcile cross-file conflicts; run the five gates; audit the joined diff; stage and commit the single coherent set on `release/v0.6.0`; report the final candidate to independent reviewers F and G.

**Token discipline.**
- Brief agents by reference — plan section numbers, canonical concern IDs and `file:line` anchors — never by pasting whole documents, prior reports or conversation history.
- Reuse the six verified reports in section 1 as settled dispositions. Do not re-derive CONFIRMED or REFUTED findings; only investigate genuinely open boundaries.
- Dispatch independent work in one parallel batch; keep at most four concurrent roles including the coordinator.
- Use the fixed handoff contract in section 6 verbatim; reject free-form prose reports.
- Read the 2–3 files a decision actually depends on; no repo-wide sweeps to restate known facts.
- Escalate `BLOCKED_AUTHORITY` and `BLOCKED_TECHNICAL` immediately instead of expanding context or inventing a workaround.

**Boundaries.** The coordinator grants no execution authority by itself: no implementation write before T0 is resolved by the governing authority or explicit operator direction; no test create/edit/run, no test campaigns, no product operations; single existing checkout; `release/v0.6.0` only; coordinator alone stages and commits; no force push, no master; preserve unrelated user work; never modify `/home/vagrant/pontivus-awb`.

**State.** The coordinator is one persistent session. Follow-ups go to its session ID so it retains allocation, handoff and gate state. It reports concise disposition, not narrative: confirmed findings closed, refuted findings dropped, open prerequisites, exact gate results and the candidate SHA.
