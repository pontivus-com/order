# December 1 UAT — transition guard and causal recovery investigation

**Evidence revision:** `62064dd285e45355eaf5d1596ef8c1cf632f47b2` on release/v0.6.0; product source is identical to report baseline. [Coverage audit](coverage-audit.md) owns E01–E29, C01–C10 and proof dispositions; [plan](../implementation-plan.md) governs T00–T02. This review owns guard analysis and candidate resolutions only. Historical incident evidence is optional; source-derived controlled cases establish the relevant propositions. Transfer independently resolved deltas to existing iteration functional/technical owners; no executable PASS, production authorization or new permanent authority.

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
| OPEN free input | Null request only, no proposal. ActivityWorkspace:84–104 requires latest-turn final message; newly accepted OPEN batches require that anchor. Do not remove it to hide E06. Distinguish legitimate successor states per §2.3; historical event reconstruction is optional. |
| PENDING | lifecycle.ts:538–635 folds exact creation/intent/disposition chronology. Current OPEN and exact proposal required for disposition; no cancel/free input. Wrong deterministic path can persist under stage.ts:676–803 and later fail adoption. |
| Reject | stage.ts:1580–1622 records REJECTED only, no provider call or write. Ordered preceding proposal/disposition and next free HUMAN_INPUT_RECEIVED can bind same-Run refinement where unambiguous. Across attempts distinguish abandoned history from outstanding feedback. |
| Adopt | stage.ts:1360–1550 independently verifies applicability and records intent before effect; exact readback + ArtifactRef/disposition, no promotion. Recheck role/path/layer/base/current decision; preserve existing exact effect owner. |
| Material changed | submitRunInput:1187–1228 checks contextHash before input persistence; runStageTurn:853–899 checks baseline/project delta after input admission. E15/E19: verify full material/session before accepting next prompt; if freshness cannot be established, use explicit handoff, not forced failed input or silent new snapshot. E28: an actual stale upstream owner needs a lawful return rather than repeated Retry. |
| Completion | stage.ts:422–675 checks exact output, authority, bytes, structure, schema outcome, PLAN block and R3 validity. Conformance/dependencies/transition atomic. Mechanical chronology in lifecycle.ts:747–788 cannot establish semantic decision coverage alone; prompt explicitly asks for coverage. Test unrelated adoption and fresh attempts with authorized direct Save. |
| Block/cancel/retry | stage.ts:772–801 blocks Run/owner; coordinator.ts:504–568 admits cancel absent proposal and preserves stage, but E27 interrupt-before-final-guard race needs correction. Retry is a new attempt. Resume restores owner only after resolved blocker; classification eligibility is not evidence of resolution (E18). |
| R3 | Own review proposal admitted by core; default UI route omits proposal priority (E09). Four typed upstream returns, correction then fresh independent R3; no direct R3 edit or repair of higher authority. |

### 2.1 Bounded repair is not generic semantic repair

src/shell/opencode.ts:1471–1487 parses JSON and canonical RunEventPayload; :1873–1922 makes one deny-all FORMAT_REPAIR turn when that parse fails. Later daemon semantic admission is outside this block. GW-DOC-OPENCODE-INTEGRATION-V1 forbids repository tools during format repair. A syntactically valid event with non-reconstructable unifiedDiff is not presently repaired by this mechanism. Candidate resolution: verify exact interpreter/Git applicability before actionable persistence. If semantic failure is outside format-repair authority, use classified failure and intelligible Retry/refinement. Extending the one bounded repair to payload applicability requires explicit scope, permission, diagnostic and failure-law resolution, not another unbounded model invocation. Retain adoption-time recheck.

### 2.2 Restart and lost-session matrix

P6 §21 says WAITING_FOR_INPUT survives and RUNNING STAGE becomes FAILED/COORDINATOR_INTERRUPTED. P6 §11 requires durable ADOPTION_IN_PROGRESS survive interruption. Startup terminalization before intent reconciliation contradicts the latter (E16). tests/daemon-lifecycle.test.ts:754–897 seeds OPEN, intent and applied bytes, then invokes tick without startup recovery. tests/run-stage-certification.ts:975–989 asserts interrupted adoption Run becomes FAILED with unresolved event, not durable-intent settlement. Neither alone proves full restart.

| Persisted state | Actual source behavior | Candidate resolution / required proof (not admitted) |
|---|---|---|
| PROCESSING, no result | Generic RUNNING -> FAILED | No silent resend of uncertain prompt. Preserve trigger, accepted input and diagnostics; fresh attempt reconstructs relevant evidence without claiming prior response. |
| OPEN, no proposal | Generic RUNNING -> FAILED | Existing fresh-attempt law; Retry current owner. No same-session assumption. |
| REQUIRED_INPUT | WAITING_FOR_INPUT survives; fresh session path can materialize current delta | Preserve exact request/answer and retained method/model; prove prior full material identity from admissible retained evidence or explicit new attempt. Never assume fresh workspace equals lost session. No automatic unanswered-question replay or lost response. |
| PENDING, no intent | Run CLOSED, historical fold still PENDING | Minimum-change recommendation: preserve existing P6 RUNNING interruption retirement; proposal remains historical and never automatically applied. Show current Retry/refinement with relevant history, not dead Adopt/Reject. No ordinary disposition on CLOSED Run; preserving pending decision across restart would require a separate explicit authority amendment. |
| ADOPTION_IN_PROGRESS before write | Run CLOSED before tick | Reconcile already-admitted intent before generic retirement at startup, independently of productive provider readiness, using exact owner/base/path/authority and same intent; no new intent. Reuse existing reconciliation owner, not another durable state. |
| Intent after write before disposition | Same contradiction | Reverse-apply proof of exact already-applied postimage, one ArtifactRef/disposition; no reapply. |
| Intent cannot settle safely | Reconciliation may throw before unrelated dispatch | Preserve intent and exact diagnostic; no rejection after intent, false ADOPTED or repeated effect. Isolate affected WorkItem using existing owner/guard; render lawful exact retry once prerequisites restored. Resolve irreversible stale-base conflict disposition explicitly, not by discarding intent or blocking unrelated productive work. |

Normal post-adopt continuation: existing separate Cancel and Start are not an atomic material handoff. Recommended minimum-change design for review: extend the existing stage-start owner with an explicit exact-current-Run continuation variant, only when current OPEN/no unresolved proposal, adopted identity and full material change are proven. Resolve fresh context and current instruction selection before retiring prior attempt; under one per-WorkItem mutation boundary recheck stage/owner, old Run, disposition and new material, retire with explicit operator-authorized cancellation semantics (no synthetic FAILED or COMPLETED) and create one new STAGE_STARTED/retained binding. Stop/drain old session without reusing workspace, preserve exact prior history and pending operator text until admitted; no new runtime state or automatic provider turn on Adopt. If full material still admits same Run, use existing input command; actual stale upstream owner follows §3.1, not same-stage restart. The exact command discriminant, retirement evidence, atomicity and draft handoff need independent design disposition, not implementation inference.

### 2.3 Source-derived regression cases for E04/E06

Historical bytes/events are optional corroboration in audit §2, not a blocker. The following cases follow directly from the existing parser, stage provider admission and interaction fold; they are controlled proof requirements, not claims of reproduced historical incidents.

- **Malformed but schema-valid proposal:** on an actual deterministic Markdown target with bytes `old\n` and its real SHA, use exact headers `--- a/<target>\n+++ b/<target>\n` and `@@ -1 +1 @@\n-old\n+new\n\n`. The final extra blank line remains after the hunk counts are consumed, so interpretMarkdownProposal:97–131 rejects with the reported "expected a single-target text hunk". A proposal plus nonblank AGENT_MESSAGE_FINAL satisfies the existing event envelope; stage.ts:680–803 does not interpret the diff. Current ordinary PENDING/disabled Adopt is therefore a source-reachable counterexample. A positive control omits the extra blank line and must reconstruct `new\n`, prove independent Git postimage and adopt through actual UI. Also test exact wrong deterministic target with otherwise valid diff and stale base after initial admission. Do not infer the historical agent generated this synthetic example or relax the parser.
- **Multiple successive turns:** from one real STAGE Run with valid settled AGENT_MESSAGE_FINAL, accept free input (null request ID), settle another valid final message with no control, then submit again. lifecycle.ts:428–513 derives OPEN repeatedly; the current UI anchor is legitimate. Exercise the alternatives after the second response: new PENDING proposal → review rather than composer (E03/E09); required question → exact question/answer; invalid event/patch → classified recovery, not false OPEN; valid block/completion → exact current owner/next stage. Include rejection/refinement, another revised proposal and successful adoption within the same WorkItem. Test actual UI admission, exact response and successor rather than assuming composer always visible. No original UAT DB or additional operator session required.

## 3. Execution, recovery and authority guard decisions

Source findings E21–E29 are consolidated in [coverage audit §1](coverage-audit.md#1-findings-and-evidence). They are part of the existing U2-F07/F08 workflow review, not a separate campaign. The following matrices resolve interactions between existing transition owners; candidate functional changes require explicit disposition.

### 3.1 Blocker and return decision inventory

GW-DOC-WORK-LIFECYCLE §2.2 and GW-DOC-CANONICAL-CONTRACTS §21/§38 govern. P6 text still speaks of atomically blocking task and WorkItem on cancellation/loss/precondition whereas admitted F01 concurrency source permits independent progress. Reconcile wording with exact current F01 authority; do not infer new global blocking or task-local Resume during ACTIVE. Preserve budgets and signed identity.

| Cause | Existing authorized semantic result / unresolved branch |
|---|---|
| SPEC_INVALID / SCOPE_BREACH | PLAN, old Approval historical |
| GOVERNANCE_BREACH | DESIGN |
| BLOCKED_FOR_REANALYSIS | Exact declared R1/R2/DESIGN/PLAN |
| APPROVAL_STALE | Earliest proven changed material owner R1/R2/DESIGN/PLAN/R3; P6 §21 routing. E25/E28: stale idle/pre-signoff material requires explicit typed owner observation and rechecked return using existing authority/transition owners. Do not use execution.ts:886 fallback PLAN when no owner proven; operational read failure stays precondition/environment. |
| PRECONDITION_FAILED / ENVIRONMENT_BLOCKED | Settle exact task and derive aggregate from current sibling/dependency facts. Resume only when controlling external prerequisite resolved (mechanical check where decidable, explicit human resolution for non-mechanical blocker if authorized). Class eligibility plus current material alone does not prove resolution. Preserve no automatic retry or semantic budget charge. |
| TEST_FAILURE / REVIEW_FAILURE / CHANGE_BLOAT | One semantic repair per class, recurrence blocks. |
| PROVIDER_FAILURE / COORDINATOR_INTERRUPTED | One same action-key automatic replacement, second blocks; no semantic budget charge. |
| CANCELLED | No automatic retry; exact lawful Resume; QA retains submission. |
| Exhausted semantic/operational budget | Existing executionBlockerResolved refuses Resume. Recommend explicit operator reauthorization return to PLAN when aggregate BLOCKED, exact current Approval/task controlling exhausted class, no active sibling and no competing mutation. Existing EXECUTION_RETURN and new normal R3/sign-off sequence; retain old Approval/tasks/Runs, no budget reset or invented stale/worker verdict. This is a new functional decision requiring admission; until then show honest blocked/reauthorization limitation, not an enabled impossible Resume. |
| All ALREADY_SATISFIED / mixed CANDIDATE_DONE | All-no-op terminal; mixed exact aggregate enters Acceptance + atomic OPENED. |

## 4. Verification disposition

Existing exact case-body evidence and proof gaps are consolidated in [coverage audit §3.4](coverage-audit.md#34-proof-mapping-and-existing-case-body-dispositions). Do not duplicate the test inventory here. The additional guard and handoff propositions in §§2–3 and the disposition table below map to the existing P01–P10 requirements; preserve all narrower useful cases.

Acceptance C08: P6 §38.3 requires exact current WorkItem/Approval/sequence first, source/material freshness before candidate proof, then exact member lineage, round hashes, criterion/evidence. authority.ts:500–594 performs observation/recheck; coordinator.ts:187–287 repeats current admission and transactional sequence; lifecycle.ts:1745–2014 derives report, one-task submission, retest, withdrawal, no-op challenge, accept. server.ts:916–969 has strict commands, work-item-source.ts:639–680 targeted source reconciliation. execution.ts:1679–1726 queued-admission atomically creates reviewer/REVIEW_STARTED, task/WorkItem changes; stale/unavailable proof prevents admission. E22 is the specific downstream recovery break. Preserve all nine CandidateReviewEvent tags, both reanalysis reasons, independent QA assessment set, human disposition and exact candidate replacement. Remaining proof: every one-task submission, queued diagnostic, withdrawal/retest/reanalysis and historical branch, exact late changes. No generic chat or new workflow engine.

## 5. Integrated candidate dispositions for review

The source-derived defects and transition inventory are sufficient to continue design without historical incident recovery. The following consolidate related decisions; do not split one causal correction into disconnected buttons or introduce parallel state. Each decision must be independently dispositioned and transferred to its existing iteration requirements/solution owner before implementation. Unaffected higher authority remains binding.

| Decision / evidence | Recommended bounded resolution and review boundary | Required proof |
|---|---|---|
| Proposal and feedback — E03–E10, E13, E15/E19/E20 | Use existing pure interpreter and shell verification before actionable persistence; validate exact full provider batch and retain adoption-time recheck. No generic semantic format repair expansion without authority. Current-following UI promotes pending/required/continuation; deliberate historical/dirty inspection remains separate. Rejection closes one exact proposal; explicit subsequent operator feedback binds its causal event and current artifact. Across attempts retain relevant accepted questions/answers/dispositions and actual current artifact; no chat authority or ambient transcript. R3 shares own-output review, not upstream repair. | P01–03/P05/P09: source cases §2.3, every authoring stage, multi-turn refinement and actual adopted revision/conformance. |
| Full-material handoff — E08/E15/E19/E28 | Adopt does not promote. Prefer explicit current-owner Continue variant through existing stage admission as described in §2.2; only create new Run when full material/session no longer valid, preserve old retained evidence; actual upstream stale owner returns through existing authority. Currentness observation is read-only. Distinguish missing/stale material, operational failure and already valid continuation; no failure-driven routine UX. | P01/P03/P05: unchanged vs changed delta with unchanged contextHash, changed refs, repeated command and failed re-resolution, exact draft and new binding. |
| Durable intent/restart and Cancel — E16/E27 | Settle exact admitted intent before generic RUNNING retirement; isolate failed recovery, no provider prerequisite for repository effect. Pending without intent becomes historical under existing restart law; exact required input remains reconstructable. Serialize effect admission and provider settlement so rejected Cancel cannot interrupt a still-valid proposal. Intent conflict without exact safe effect requires governed failure/recovery disposition, not an automatic reject; resolve exact command/guard/transaction order. | P03/P10: every restart row §2.2, before/after write, missing account, stale target, exact once effects, delayed Cancel/result winner. |
| Aggregate and authority ownership — E17/E21–E25/E28 | Use one current-Approval fence and task settlement transaction for admission, failures, cancellation, candidate publication and continuation; actual current task set drives aggregate and completion. Old Approval returns invalidate only its outstanding work; preserve historical evidence without late revival. QA Resume must atomically readmit exact linked role/trigger; no generic BUILDER. Pre-signoff and idle EXECUTION stale material need typed exact-owner observation and explicit rechecked return; no fabricated stale reason. | P04–07/P10: mixed/blocked/success finalization orders, true between-role vs stranded task, invalidated siblings, stale idle/current restored and QA direct/replacement roles. |
| Blocker recovery — E12/E18/E22/E25 | Preserve admitted aggregate BLOCKED Resume and existing budget law; bind actual controlling class and proof of resolved prerequisite, not state label alone. Exhausted-budget reauthorization proposal §3.1 requires functional disposition and exact new Approval path; no reset or unauthorized upstream return. | P05–07/P10: every classification §3.1, failed and successful resolution, active sibling, no-work/capacity, exhausted refusal and admitted reauthorization. |
| Existing Settings and configuration — E01/E02/E26/E29 | Preserve F01/F05/F06 and retained compatibility. Distinguish bootstrap from assignment readiness; bind default Save validation to admitted account/config activation. Separate cold recovery from live scheduler rearm; reconcile migration scope with P6 §35.7 before choosing guard/effect changes. T02 owns layout/theme/component decisions. | P08/P09/P10: existing config/Account/Save/F06 cases plus actual UI/productive readback, forced account/catalog interleaving, rejected active-work mutation and other-repository migration. |

**Remaining source/admission work:** review the exact current and retained F01/F06 deltas against conflicting P6 wording; resolve the proposed handoff, durable-intent failure, explicit stale return and exhausted-budget reauthorization semantics and their exact typed ingress/identity/recovery rules. Complete actual per-case equivalence and negative/outcome mapping for all C rows using audit §3.4, particularly less-exercised Settings/account/root migration and Acceptance withdrawal/reanalysis/queued diagnostic branches; prove nothing from case names alone. T02 owns geometry/component selection. Independent review then consolidates accepted deltas into the functional and technical owners and freezes the exact path/test ownership before dispatch. No SQLite access, historical reconstruction, new operator UAT, new document, executable verification or production source change is a prerequisite for this source/design review; actual installed/browser/provider proof remains required at T09/T10.
