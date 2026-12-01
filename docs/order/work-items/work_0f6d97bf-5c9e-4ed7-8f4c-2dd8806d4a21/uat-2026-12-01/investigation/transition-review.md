# December 1 UAT — transition guard and causal recovery investigation

**Evidence revision:** `d3999f0ba6651f9e69a4fb680a0b79748e16f7a0` on release/v0.6.0. Product source is identical to the report baseline. [Coverage inventory](coverage-audit.md) owns C01–C10, E01–E20 and retained historical observations. [Plan](../implementation-plan.md) governs T00–T02. This is intermediate research, not new product requirements, approved technical decisions, native R3 or executable PASS. Transfer independently resolved deltas into the appropriate functional/technical owner only after review. Preserve original evidence and permanent authorities.

## 1. Exact mutation ingress crosswalk

All 38 exported mutating adapters were extracted from ui/src/http.ts with actual HTTP method and route. The existing C groups identify their actual UI and daemon owners. Route templates are normalized for readability; w/a/t/r/e denote exact WorkItem/Approval/task/Run/RunEvent. Full-source Save is alternate ingress, not a second required editor. Account login status GET is additionally effectful: server.ts:714–734 polls exact attempt and resumes scheduling on terminal result. Global POST /api/tick (server.ts:602–617) requires daemon/CLI Bearer, not a browser control. This source-set check does not prove rendered reachability.

| Inventory | Adapter | Actual ingress |
|---|---|---|
| C02.02 | `reconcileWorkItemSources` | `POST /api/work-item-sources/reconcile` |
| C02.01 | `createWorkItem` | `POST /api/work-items` |
| C02.03 | `saveWorkItemSource` | `PUT /api/work-items/:w/source` |
| C02.03 | `saveWorkItemSourceBody` | `PUT /api/work-items/:w/source/body` |
| C02.04 | `updateWorkItemTitle` | `PATCH /api/work-items/:w/title` |
| C02.05 | `setWorkItemArchived` | `PATCH /api/work-items/:w/archive` |
| C02.07 | `commitWorkItemDocumentation` | `POST /api/work-items/:w/documentation-commit` |
| C08.01 | `reportCandidateFinding` | `POST /api/work-items/:w/approvals/:a/qa/report` |
| C08.03 | `submitCandidateFindings` | `POST /api/work-items/:w/approvals/:a/qa/submit` |
| C08.05 | `recordCandidateRetestFailure` | `POST /api/work-items/:w/approvals/:a/qa/retest-failed` |
| C08.06 | `recordCandidateDisposition` | `POST /api/work-items/:w/approvals/:a/qa/disposition` |
| C08.07 | `requestCandidateReanalysis` | `POST /api/work-items/:w/approvals/:a/qa/reanalysis` |
| C08.09 | `acceptCandidate` | `POST /api/work-items/:w/approvals/:a/qa/accept` |
| C08.02 | `prepareCandidateTestCopy` | `POST /api/work-items/:w/approvals/:a/qa/prepare-test-copy` |
| C08.08 | `reconcileAcceptanceSource` | `POST /api/work-item-sources/reconcile` |
| C03.01 | `startInteractiveRun` | `POST /api/work-items/:w/runs` |
| C03.04/05 | `submitRunInput` | `POST /api/runs/:r/input` |
| C03.07/C07.07 | `cancelRun` | `POST /api/runs/:r/cancel` |
| C03.07 | `resumeWorkItem` | `POST /api/work-items/:w/resume` |
| C07.08 | `resumeExecutionTask` | `POST /api/work-items/:w/resume` |
| C06.04/C08.08 | `reconcileWorkItemAuthority` | `POST /api/work-items/:w/reconcile-authority` |
| C06.03 | `signOffWorkItem` | `POST /api/work-items/:w/signoff` |
| C04.04 | `adoptProposal` | `POST /api/run-events/:e/adopt` |
| C04.03 | `rejectProposal` | `POST /api/run-events/:e/reject` |
| C07.01 | `startExecutionTask` | `POST /api/work-items/:w/tasks/:t/start` |
| C02.06 | `saveArtifactContent` | `PUT /api/artifacts/:artifact/content` |
| C01.06 | `putAgentInstructions` | `PUT /api/settings/agent-instructions` |
| C01.02 | `connectRepository` | `POST /api/settings/repositories/connect` |
| C01.03 | `updateRepositoryGitIdentity` | `PUT /api/settings/repositories/git-identity` |
| C01.03 | `disconnectRepository` | `POST /api/settings/repositories/disconnect` |
| C01.05 | `updateConfiguredModel` | `PUT /api/settings/model` |
| C01.04 | `updateReferenceRoots` | `PUT /api/settings/reference-roots` |
| C01.04 | `migrateWorkItemDocumentRoot` | `PUT /api/settings/repositories/document-root` |
| C01.08 | `activateOpenCodeAccount` | `POST /api/opencode/accounts/:account/activate` |
| C01.08 | `renameOpenCodeAccount` | `PATCH /api/opencode/accounts/:account` |
| C01.08 | `removeOpenCodeAccount` | `DELETE /api/opencode/accounts/:account` |
| C01.07 | `startOpenCodeAccountLogin` | `POST /api/opencode/accounts/login` |
| C01.07 | `cancelOpenCodeAccountLogin` | `DELETE /api/opencode/accounts/login/:attempt` |

## 2. Stage interaction, authority and AI guard review

Authority: GW-DOC-WORK-LIFECYCLE §2.2, GW-DOC-LIFECYCLE-CONTEXT Interactive stage runs, GW-DOC-CANONICAL-CONTRACTS §§11–12,21, GW-DOC-WORKBENCH-UX-V2 §§15,21.4 and GW-TR-078-PRODUCTIVE-PROVIDER-WORKSPACE-FRESHNESS. Preserve independent R3. R2 may propose existing resolved P2/P3 GOVERNANCE material; DESIGN may propose P4/P5/P6; other STAGE roles propose own deterministic output (stage.ts:318–419). Permanent authority proposal layer/path admission differs from lifecycle artifact role/path.

| Edge | Current source evidence and required review |
|---|---|
| Start | stage.ts:1065–1175, server.ts:1004–1018: ACTIVE pre-signoff, no active Run, fresh upstream, exact baseline, instruction binding and STAGE_STARTED. IDEA advances only there. Verify archive/current/historical/foreign guards. |
| Processing result | lifecycle.ts:650–824 requires compatible control, at most one message/proposal, nonblank final message for OPEN, exact stage/role; stage.ts:980–1029 validates before persistence. A valid JSON event can still carry malformed or wrong-target diff (E05). |
| Required input | lifecycle.ts:428–513 and stage.ts:1187–1269 bind exact unresolved request and record answer before scheduling. WAITING_FOR_INPUT -> RUNNING not stage change. Wrong/missing/duplicate request refused. INFORMATION/EVIDENCE vs durable decision categories must be reconstructed appropriately. |
| OPEN free input | Null request only, no proposal. ActivityWorkspace:84–104 requires latest-turn final message; newly accepted OPEN batches require that anchor. Do not remove it just to hide E06. Exact historical event sequence remains required. |
| PENDING | lifecycle.ts:538–635 folds exact creation/intent/disposition chronology. Current OPEN and exact proposal required for disposition; no cancel/free input. Wrong deterministic path can persist under stage.ts:676–803 and later fail adoption. |
| Reject | stage.ts:1580–1622 records REJECTED only, no provider call or write. Ordered preceding proposal/disposition and next free HUMAN_INPUT_RECEIVED can bind same-Run refinement where unambiguous. Across attempts distinguish abandoned history from outstanding feedback. |
| Adopt | stage.ts:1360–1550 independently verifies applicability and records intent before effect; exact readback + ArtifactRef/disposition, no promotion. Recheck role/path/layer/base/current decision; preserve existing exact effect owner. |
| Material changed | stage.ts:1187–1228 checks contextHash before input persistence; runStageTurn:853–899 checks baseline/project delta after input admission. Full freshness even if contextHash equal. Expected adoption must not require forced failed user message. |
| Completion | stage.ts:422–675 checks exact output, authority, bytes, structure, schema outcome, PLAN block and R3 validity. Conformance/dependencies/transition atomic. Mechanical chronology in lifecycle.ts:747–788 cannot establish semantic decision coverage alone; prompt explicitly asks for coverage. Test unrelated adoption and fresh attempts with authorized direct Save. |
| Block/cancel/retry | stage.ts:772–801 blocks Run/owner; coordinator.ts:504–568 cancel only absent proposal, preserves stage. Retry is new attempt. Resume restores owner only; distinguish recoverable blocker from precondition/authority return. |
| R3 | Own review proposal admitted by core; default UI route omits proposal priority (E09). Four typed upstream returns, correction then fresh independent R3; no direct R3 edit or repair of higher authority. |

### 2.1 Bounded repair is not generic semantic repair

src/shell/opencode.ts:1471–1487 parses JSON and canonical RunEventPayload; :1873–1922 makes one deny-all FORMAT_REPAIR turn when that parse fails. Later daemon semantic admission is outside this block. GW-DOC-OPENCODE-INTEGRATION-V1 forbids repository tools during format repair. A syntactically valid event with non-reconstructable unifiedDiff is not presently repaired by this mechanism. Candidate resolution: verify exact interpreter/Git applicability before actionable persistence. If semantic failure is outside format-repair authority, use classified failure and intelligible Retry/refinement. Extending the one bounded repair to payload applicability requires explicit scope, permission, diagnostic and failure-law resolution, not another unbounded model invocation. Retain adoption-time recheck.

### 2.2 Restart and lost-session matrix

P6 §21 says WAITING_FOR_INPUT survives and RUNNING STAGE becomes FAILED/COORDINATOR_INTERRUPTED. P6 §11 requires durable ADOPTION_IN_PROGRESS survive interruption. Startup terminalization before intent reconciliation contradicts the latter (E16). tests/daemon-lifecycle.test.ts:754–897 seeds OPEN, intent and applied bytes, then invokes tick without startup recovery. tests/run-stage-certification.ts:975–989 asserts interrupted adoption Run becomes FAILED with unresolved event, not durable-intent settlement. Neither alone proves full restart.

| Persisted state | Actual source behavior | Candidate resolution / required proof (not admitted) |
|---|---|---|
| PROCESSING, no result | Generic RUNNING -> FAILED | No silent resend of uncertain prompt. Preserve trigger, accepted input and diagnostics; fresh attempt reconstructs relevant evidence without claiming prior response. |
| OPEN, no proposal | Generic RUNNING -> FAILED | Existing fresh-attempt law; Retry current owner. No same-session assumption. |
| REQUIRED_INPUT | loadRunningRuns excludes WAITING_FOR_INPUT | Exact question+answer, re-prove material, retained method/model, fresh provider session if needed. Stale material requires explicit re-resolution, not lost answer. |
| PENDING, no intent | Run CLOSED, historical fold still PENDING | No automatic adoption. Decide whether pending decision survives by explicit admission amendment or is historical with Retry under existing restart law. Closed Run cannot expose ordinary Adopt/Reject. |
| ADOPTION_IN_PROGRESS before write | Run CLOSED before tick | Candidate minimum-change: settle exact admitted intent before generic retirement while correct owning OPEN identity persists. Verify base/target/authority. |
| Intent after write before disposition | Same contradiction | Reverse-apply proof of exact already-applied postimage, one ArtifactRef/disposition; no reapply. |
| Intent cannot settle safely | Reconciliation can throw before unrelated dispatch | Diagnose recovery preserving intent; no rejection after intent, false ADOPTED, or global scheduler failure caused by unresolved one-WorkItem intent. Exact recovery policy needs decision. |

Normal post-adopt continuation: existing separate Cancel and Start are not an atomic material handoff. Cancel represents human abandonment; Start refuses an active Run. Candidate choice is one coherent operator continuation using existing owners, rechecking full identity, truthfully retiring the superseded attempt and admitting a fresh stage attempt only when necessary. Resolve permissible status/classification, exact command and retained identity before implementation. Preserve accepted input, old immutable binding and artifact evidence. No rewritten contextHash, automatic provider invocation merely from Reject/Adopt, or artificial failure.

### 2.3 Exact historical evidence blocker E04/E06

Installed SOURCE_COMMIT and two retained R1 request/submission/diagnostic groups are recorded in coverage audit §2. The connected workspace reader is text/read-only and cannot query SQLite or obtain coherent DB+WAL snapshot. The current local checkout lacks the remotely committed package. Local investigator must use a verified read-only transaction with committed WAL visibility on installed order.sqlite3: retrieve exact Run/WorkItem row and ordered RunEvents, original proposal unifiedDiff and target/base identity, disposition, second input/request/response IDs, provider admission diagnostic/failure and exact artifact bytes or absence. Match retained trigger IDs. Keep unrelated private prompts/credentials local. Compare the actual diff with existing interpreter and independent Git check in isolated scratch using proven base; if historical base unrecoverable label controlled equivalent, never fabricate historical patch. No new productive turn or mutation needed. Exact historical cause remains open.

## 3. Additional execution and downstream findings

These extend E01–E20. They are source-derived counterexamples/exposures under U2-F07/F08, not additional reported UAT symptoms, new product scope, or executable failures.

| ID / inventory | Evidence and consequence | Disposition / required proof |
|---|---|---|
| E21 / C07.04–08 | Checkout or productive provider admission failure at execution.ts:612–617,740–754,1098–1118 calls run.ts:767–793; only Run failure recorded. Task remains RUNNING. continuationForRunningTask:1464–1528 handles operational loss, candidate, repairable failure, otherwise throws. trackExecutionDrive:353–369 logs and removes drive. Later tick can fail on same link before independent work. | Confirmed missing durable task/aggregate settlement for PRECONDITION_FAILED/ENVIRONMENT_BLOCKED. Force real checkout/admission failure for BUILDER/REVIEWER/REMEDIATOR including QA. Exact failure class/event, blocked task, correct aggregate and lawful recovery; no automatic retry or budget charge. |
| E22 / C07.08, C08.03–04 | coordinator.ts:643–675 accepts cancelled or environmental/precondition-blocked task with current material and QA lineage, sets task RUNNING and WorkItem ACTIVE but creates no Run. continuationForRunningTask has no resumed-QA-cancellation or nonrepairable-admission branch. A directly cancelled QA REVIEWER before result has no candidate/failure control in own events; continuation throws. P6 §1176 requires exact linked role readmission. | Confirmed source counterexample. Preserve submission/role/trigger/context/retained binding/budgets. Test directly cancelled reviewer, successor reviewer/remediator and actual resumable local failure. No unrelated BUILDER; if continuation not admitted govern upstream return. |
| E23 / C07.02,07–09 | executionAggregateBlockDecision:337–347 computes projected block from async precommit observation; applyExecutionBlockDecision:353–367 rechecks owner/Approval only; completeExecutionAggregate:386–395 uses stale boolean for block. Two independent RUNNING tasks can each observe other RUNNING before both settle BLOCKED, leaving ACTIVE with no progress. Block+success race likewise. | Source-reachable interleaving, not reproduced. Force both decisions before either transaction, both commit orders, dependency changes. Derive aggregate from current task facts at atomic settlement using existing pure owner; preserve provider concurrency. |
| E24 / C07.06–09 | blockOldApprovalAndReturn:427–439 and sqlite.ts:1819–1827 block old outstanding tasks, not active sibling Runs. runAcceptsFinalization:313–316 checks only RUNNING; persistence/publication :318–334,473–507 lack current owner fence; approvalFreshness:1715–1758 checks material, not active authority. A sibling returns PLAN for scope breach without changing bytes; another may still finalize no-op against fresh bytes (:796–814) or attempt second upstream return. | Confirmed missing causal owner fence; force interleaving. No old task revival/current candidate/second owner return. Settle/drain only old-Approval Runs and retain evidence, not unrelated WorkItems. |
| E25 / C07.01,08, C06.04 | startEligibleTask:1730–1734 skips stale current material; exact manual start :1598–1600 rejects; Resume refuses stale. WorkItemWorkspace:483–498 recognizes package stale owner only AWAITING_SIGNOFF; reconcile-authority owner currently signoff/Acceptance (lifecycle.ts:340–345). No current explicit idle-EXECUTION material stale return found. | Confirmed source reachability gap distinct from actual source reconciliation and running preflight return. Resolve lawful exact-owner return/observation, active/blocked/idle and restored material, no fabricated failure Run. |
| E26 / C01.05–06,C03.02,C07.01 | Current F06 baseline differs from earlier audit: settings.ts:520–573 short guard before selector/catalog validation and expected hash write; contracts.ts:1665–1707 historical v1 + new v2 binding. Productive readiness no longer globally excludes configured-but-unavailable default (missing default bootstrap remains). installationReadiness:321–350 still MODEL_INVALID; app.tsx:579–587 labels all blockers Required before productive work. Legacy unbound methods return null in run.ts:438–479; stage.ts:820–833 fallback current default. | Preserve existing F06 authority. Current source corrections not verified PASS. Distinguish install/bootstrap from assignment-local availability and retained history; clarify legacy policy before restart changes. Prove no silent substitution within retained chain; actual provider entitlement separate. |
| E27 / C03.07,C07.07 | cancelRunUnlocked:504–568 requests provider interrupt before final guard/transaction. Result may settle while interrupt in flight; command can reject after effect. Provider finalization does not necessarily share runtime.ts:85–114 operator guard. | Source exposure, not observed failure. Force late proposal/terminal result versus Cancel; one lawful winner, no forbidden interrupt/effect or duplicate terminal event. Existing settlement owner, no blanket lock over provider turns. |

### 3.1 Blocker and return decision inventory

GW-DOC-WORK-LIFECYCLE §2.2 and GW-DOC-CANONICAL-CONTRACTS §21/§38 govern. P6 text still speaks of atomically blocking task and WorkItem on cancellation/loss/precondition whereas admitted F01 concurrency source permits independent progress. Reconcile wording with exact current F01 authority; do not infer new global blocking or task-local Resume during ACTIVE. Preserve budgets and signed identity.

| Cause | Existing authorized semantic result / unresolved branch |
|---|---|
| SPEC_INVALID / SCOPE_BREACH | PLAN, old Approval historical |
| GOVERNANCE_BREACH | DESIGN |
| BLOCKED_FOR_REANALYSIS | Exact declared R1/R2/DESIGN/PLAN |
| APPROVAL_STALE | Earliest actual owner R1/R2/DESIGN/PLAN/R3. Investigate current fallback PLAN without owners (execution.ts:886); distinguish operational read failure. |
| PRECONDITION_FAILED / ENVIRONMENT_BLOCKED | Resolvable task block; aggregate depends on independent progress. Actual blocker resolved, not just classified resumable. |
| TEST_FAILURE / REVIEW_FAILURE / CHANGE_BLOAT | One semantic repair per class, recurrence blocks. |
| PROVIDER_FAILURE / COORDINATOR_INTERRUPTED | One same action-key automatic replacement, second blocks; no semantic budget charge. |
| CANCELLED | No automatic retry; exact lawful Resume; QA retains submission. |
| Exhausted semantic/operational budget | Existing pure executionBlockerResolved refuses Resume; lawful new-Approval route absent from cross-step table. Requires explicit functional decision, not fabricated stale authority or reset. |
| All ALREADY_SATISFIED / mixed CANDIDATE_DONE | All-no-op terminal; mixed exact aggregate enters Acceptance + atomic OPENED. |

## 4. Exact existing case-body review

These existing cases were inspected at source, not executed. Retain their narrow proof; extend affected existing case owners and resolve standalone full names before final execution.

| File:line — exact existing case | What is proved if passing; remaining gap |
|---|---|
| daemon-lifecycle.test.ts:754 — "reconciles a pending deterministic-path proposal from repository facts on the next coordinator pass" | Seeds intent and already-applied bytes, direct tick. Not actual startup ordering or before-write interruption. E16. |
| daemon-authority.test.ts:865 — "rejects STAGE completion after durable decision input without later adoption" | Actual fake-provider input/invalid completion/retry evidence. Not semantic unrelated-adoption coverage or ordinary refinement. E07/E20. |
| daemon-source.test.ts:886 — "rejects a resumed STAGE session after a clean source HEAD advance" | Stale session case; not expected operator-adoption handoff. E15. |
| core.test.ts:3400–3495 — existing coherence assertions | Current single blocked task with ACTIVE and RUNNING without active Run expected CONVERGING. Preserve genuine partial negatives, add mixed siblings and causal between-role legal states. E17. |
| daemon-execution.test.ts:1260 — "keeps the owner ACTIVE while an eligible sibling can progress after a task-local block" | Actual eligible sibling admitted; later manually blocks sibling and derives aggregate. Not concurrent finalization race or actual UI. E17/E23. |
| daemon-execution.test.ts:1045 — "cancellation blocks execution and explicit resume returns only the task to TODO" | Seeds ordinary BUILDER, cancel/resume, TODO, no fresh Run yet. Not QA-linked actual continuation. E22. |
| daemon-execution.test.ts:1322 — "does not throw on a stale RUNNING link but still surfaces genuine continuation failures" | Seeds missing history; tests genuine error. Not real classified invocation failure with valid Run history. E21. |
| daemon-execution.test.ts:1358 — "refuses Resume when the selected task's blocker class is an exhausted repair budget" | Blocked seeded failure rejection. Not lawful reauthorization or UI guard. E18. |
| daemon-runtime-observability.test.ts:13 — "persists local admission failure without fabricating PROVIDER_FAILED" | Direct helper on STAGE; correct event/class, no provider failure. Not execution aggregate settlement. E21. |
| daemon-authority.test.ts:1128 — "does not let a running execution Run overwrite an observed source-drift return" | Single delayed BUILDER/source drift. Not multi-sibling old-Approval return. E24. |
| daemon-commands.test.ts:1110 — "rejects Resume when approval currentness changes during admission" | Seeded BLOCKED and changed plan. Seed lacks controlling failure history; refusal cannot isolate stale-material cause. No lawful recovery. E25. |
| daemon-settings.test.ts:86 — "does not globally exclude ready repositories for a configured but unavailable default model" | Installation MODEL_INVALID and ready root. Not actual stage admission or truthful Queue explanation. E26. |
| daemon-settings.test.ts:821 — "saves a modelSelection edit with a fresh whole-config SHA and fails closed on a stale hash" | Existing persistence identity; retain in Settings work. Not actual entitlement. |
| browser.spec.ts:7682 — "OPEN continuation keeps the agent anchor visible and admits exactly one current reply composer" | Rendered OPEN proof, not provider-mediated reject/refine/adopt journey. E06/E07. |
| browser.spec.ts:8180 — "UAT T03 proposal decisions are primary and mutation-safe" | Existing isolated disposition/selection, not same-WorkItem progression or current-following R3. E03/E09/E11. |
| browser.spec.ts:8988 — "native Acceptance uses one exact current decision and historical round stays read-only" | Seeded current/historical decision. Not actual scheduler/reviewer/correction/retest round. |

Acceptance C08: P6 §38.3 requires exact current WorkItem/Approval/sequence first, source/material freshness before candidate proof, then exact member lineage, round hashes, criterion/evidence. authority.ts:500–594 performs observation/recheck; coordinator.ts:187–287 repeats current admission and transactional sequence; lifecycle.ts:1745–2014 derives report, one-task submission, retest, withdrawal, no-op challenge, accept. server.ts:916–969 has strict commands, work-item-source.ts:639–680 targeted source reconciliation. execution.ts:1679–1726 queued-admission atomically creates reviewer/REVIEW_STARTED, task/WorkItem changes; stale/unavailable proof prevents admission. E22 is the specific downstream recovery break. Preserve all nine CandidateReviewEvent tags, both reanalysis reasons, independent QA assessment set, human disposition and exact candidate replacement. Remaining proof: every one-task submission, queued diagnostic, withdrawal/retest/reanalysis and historical branch, exact late changes. No generic chat or new workflow engine.

## 5. Remaining investigation and admission boundary

The source vocabulary, complete mutation-adapter set, principal guards and additional counterexamples are now explicit. Independently review all 63 groups, exact case-body equivalence and negative/recovery permutations; do not declare 100% proof from source enumeration. E04/E06 need exact local DB/WAL evidence or labelled reproduction. T02 actual computed geometry/component API verification remains separate. Resolve E15–E27 material choices against current/retained authority and F06, then transfer only accepted deltas into requirements/design. Exact source/test path envelope and one-writer partition follow that transfer. No executable test, install, production source change or independent admission performed.
