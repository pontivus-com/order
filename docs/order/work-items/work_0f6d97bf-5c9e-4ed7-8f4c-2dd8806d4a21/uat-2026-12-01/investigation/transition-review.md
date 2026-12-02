# December 1 UAT — transition guard and causal recovery investigation

**Evidence revision:** current review at branch HEAD `aa29fd54723f225b44f1cef4420c07dbe8faefdd` on release/v0.6.0; product source remains pinned to report baseline `e1042ec3c61cf91725a83403af1beba5a0cc69a1`. [Coverage audit](coverage-audit.md) owns E01–E44, C01–C10 and proof dispositions; [plan](../implementation-plan.md) governs admission. This review owns guard evidence and source counterexamples. Integrated candidate design resides in existing proposed functional/technical passages; neither establishes independent acceptance or executable PASS.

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

src/shell/opencode.ts:1471–1487 parses JSON/canonical RunEventPayload; :1873–1922 allows one deny-all FORMAT_REPAIR on parse failure. Later daemon semantic admission is outside this block. GW-DOC-OPENCODE-INTEGRATION-V1 forbids repository tools during format repair. A syntactically valid non-reconstructable diff reaches a separate admission boundary. DESIGN SD03 owns proposed classification and effect ordering.

### 2.2 Restart and lost-session evidence

P6 §21 says WAITING_FOR_INPUT survives and RUNNING STAGE becomes FAILED/COORDINATOR_INTERRUPTED; P6 §11 requires durable ADOPTION_IN_PROGRESS survival. E16 is their source ordering contradiction. tests/daemon-lifecycle.test.ts:754–897 seeds OPEN, intent and applied bytes then invokes tick without startup recovery. tests/run-stage-certification.ts:975–989 asserts interrupted adoption Run FAILED with unresolved event. Neither proves real restart settlement. PROCESSING/OPEN/PENDING without intent are retired; WAITING_FOR_INPUT can open a fresh session with no durable prior delta proof; unresolved intent before or after write encounters OPEN-only guard after retirement. Existing separate Cancel/Start cannot atomically carry a fresh-context handoff; attempt ordering alone cannot distinguish deliberate continuation from abandonment. DESIGN SD03/06 owns proposed disposition/handoff; PLAN P03 owns proof.

### 2.3 Source-derived regression cases for E04/E06

Original E04/E06 bytes/events remain unavailable (audit §2). Pinned parser/batch admission establishes malformed-input admission counterexample independent of E04; interaction fold permits multiple turns independent of E06's actual second settlement. These support E05/E07/E15 and the controlled cases below, not parser relaxation, removal of composer anchor, attribution of historical cause or observed UI reachability. PLAN §3 owns independent sufficiency disposition.

- **Malformed but schema-valid proposal:** on an actual deterministic Markdown target with bytes `old\n` and its real SHA, use exact headers `--- a/<target>\n+++ b/<target>\n` and `@@ -1 +1 @@\n-old\n+new\n\n`. The final extra blank line remains after the hunk counts are consumed, so interpretMarkdownProposal:97–131 rejects with the reported "expected a single-target text hunk". A proposal plus nonblank AGENT_MESSAGE_FINAL satisfies the existing event envelope; stage.ts:680–803 does not interpret the diff. Current ordinary PENDING/disabled Adopt is therefore a source-reachable counterexample. A positive control omits the extra blank line and must reconstruct `new\n`, prove independent Git postimage and adopt through actual UI. Also test exact wrong deterministic target with otherwise valid diff and stale base after initial admission. Do not infer the historical agent generated this synthetic example or relax the parser.
- **Multiple successive turns:** from one real STAGE Run with valid settled AGENT_MESSAGE_FINAL, accept free input (null request ID), settle another valid final message with no control, then submit again. lifecycle.ts:428–513 derives OPEN repeatedly; the current UI anchor is legitimate. Exercise the alternatives after the second response: new PENDING proposal → review rather than composer (E03/E09); required question → exact question/answer; invalid event/patch → classified recovery, not false OPEN; valid block/completion → exact current owner/next stage. Include rejection/refinement, another revised proposal and successful adoption within the same WorkItem. Test actual UI admission, exact response and successor rather than assuming composer always visible. No original UAT DB is required to author these controlled cases; exact historical branch remains unknown until observed.

## 3. Execution, recovery and authority guard evidence

Source findings E21–E44 are consolidated in [coverage audit §1](coverage-audit.md#1-findings-and-evidence). E12/E17/E18 and those findings expose authority/source discrepancies, not a new specification:

| Concern | Authority / source evidence |
|---|---|
| Aggregate and Resume | Earlier [F01–F06 requirements](../../../work_1b6f557c-689e-4f51-9b20-7e9bbd7a3e05/requirements.md) and [D01.1/D03.1/D04.1 design](../../../work_1b6f557c-689e-4f51-9b20-7e9bbd7a3e05/solution-design.md) specify four-slot fair admission and task-local aggregate/Resume. At `11c02d711a6b882542236eaf2f8c63e6d56ee7dd`, P6 §17:1028–1029 retains singleton/global exclusion; §18:1113,1195,1224 one-dispatch/aggregate-only Resume and global Cancel block; §21:1313,1334 unconditional aggregate block; §23:1408 no-globally-RUNNING scan. P4 Workbench execution Resume row :238 likewise aggregate-only. core/execution.ts:24–32 and execution.ts:1530–1780 establish plural capacity and ordinary/queued admission owners, while core/execution.ts:278–328 retains aggregate-only Resume. The scoped canonical corrections at `cf7be3623512ec1ff22e70005437664828807eb9` and subsequent owner reconciliation address these historical contradictions. SD07 owns implementation consequences; PLAN §3 controls admission. |
| Settlement | execution.ts:313–439 uses RUNNING-only result guard and asynchronous block decision; continuationForRunningTask:1416–1533 lacks admissible continuation for stranded precondition failure/direct cancelled QA. P6 §§17/21 require exact linked readmission and atomic classified failure. E43: preflight/gate/validation terminal events are committed before reaction, creating interruption window. E44: context preparation before successor creation can fail with no admitted Run to settle; prior Run's terminal identity is not the new failure owner. GW-DOC-CANONICAL-CONTRACTS §§10/17/21 now own the distinct predecessor annotation and reaction. |
| Exhausted budget | core/execution.ts:237–278 owns entitlement; :313–328 refuses exhausted/unknown Resume. No explicit reauthorization ingress in the inspected source; GW-DOC-CANONICAL-CONTRACTS §18 now owns the required branch. |
| Stale authority | authority.ts:1715–1758 approvalFreshness supplies changed owners; execution.ts:882–886 falls back to PLAN on empty owners. stage.ts:1065–1175 rejects stale Start; tests/daemon-commands.test.ts:17–189 assert no return. contracts.ts:563–570 admits expectedOwner or exact Acceptance identity; WorkItemWorkspace.tsx:483–498 observes stale owner only from signoff. |
| Scheduler/migration | F01 D03.1 prohibits recovering live work on resume. settings.ts:1049–1058 calls cold recovery on live rearm; root migration :889–1046 has target-local guard but global stop/drain. P6 §35.7 requires exact target-local admission. E34: execution.ts:1679–1750 and coordinator.ts:417–443 permit initial ordinary/queued context errors to abort remaining traversal; existing structural Start and sequence-bound QA proof do not diagnose that preparation refusal. SD07 separates initial admission from E44 entitled continuation; P6 §17 owns the scheduler-only proved SPEC_INVALID return without a Run. |
| F06 | D05.3/D06 own new stage binding, v1/v2 lineage, actual admitted model and affected readiness. Actual interim writer at d18aa7e6 run.ts:247–269 wrote version:1 model-bearing roots; current writer writes v2. Current contracts.ts:1665–1748 accepts all-model v1 roots and model-free v1, v1 prepared/submission optional model/origin, only v1 reference. run.ts:516–584 writes selected rather than separately admitted model on v1 prepared/submission; :438–479 returns null for model-free legacy and callers fall back to current default. D06's proposed strict historical reader must preserve the actually written interim shapes as historical evidence without inferring actual admission or overwriting bytes. E26 default-save guard differs from corrected assignment-save ordering. |

DESIGN SD07 owns correction; PLAN P05/P06/P07/P08/P10 own proof. Earlier F01–F06 obligations apply through the integrated PLAN; no separate implementation or competing fallback.

## 4. Verification disposition

Existing exact case-body evidence and proof gaps are consolidated in [coverage audit §3.4](coverage-audit.md#34-proof-mapping-and-existing-case-body-dispositions). PLAN P01–P10 own decisive proof including §2.3 source cases; preserve narrower useful cases.

Acceptance C08: P6 §38.3 requires exact current WorkItem/Approval/sequence first, source/material freshness before candidate proof, then exact member lineage, round hashes, criterion/evidence. authority.ts:500–594 performs observation/recheck; coordinator.ts:187–287 repeats current admission and transactional sequence; lifecycle.ts:1745–2014 derives report, one-task submission, retest, withdrawal, no-op challenge, accept. server.ts:916–969 has strict commands, work-item-source.ts:639–680 targeted source reconciliation. execution.ts:1679–1726 queued-admission atomically creates reviewer/REVIEW_STARTED, task/WorkItem changes; stale/unavailable proof prevents admission. E22 is the specific downstream recovery break. Preserve all nine CandidateReviewEvent tags, both reanalysis reasons, independent QA assessment set, human disposition and exact candidate replacement. Remaining proof: every one-task submission, queued diagnostic, withdrawal/retest/reanalysis and historical branch, exact late changes. No generic chat or new workflow engine.

## 5. Handoff to existing design owners

Cross-layer inspection at 53266196beae087ab1d979ed21aa1803dc6d2d0c is product-source equivalent to the report baseline. The M01–M09 crosswalk consolidates every finding exactly once by primary failure mechanism and identifies actual producer, carrier and consumer boundaries; cross-unit dependencies are in DESIGN/PLAN, not another specification or task/status register. Evidence and limitations remain in coverage audit §1–2.

| Remediation unit / primary findings | Shared failure mechanism and affected transition families | Existing producer → carrier → consumer; change and preservation | Technical owner / allocation |
|---|---|---|---|
| M01 E01/E02/E03/E10 | Width/height and current-action priority lost in shared slots, Settings nesting and material selection (C01.05–06/C04.02/C10.01/03). E01/E02 measured in coverage audit; E03/E10 source-confirmed. | ActivityWorkspace/RunEventTimeline → RunEvents → Dialogue/Timeline/Context/Evidence; MasterDetail/SettingsLayout → List/Selector/editor slots → Skills/Workflows/ModelRuntimeSettings. Correct shared geometry, content and ordering; preserve exact technical text, draft/hash and API. | SD01/02/04; T02/T05/T06; P09 |
| M02 E04/E05/E16/E35/E36 | Grammar-only proposal admission, provider-ready intent recovery, incomplete shared repository exclusion (C02.06–07/C04/C03.08/C10.02–03). E04 historic bytes unknown. | markdown-proposal + repository preview/apply → target/base/diff/postimage → stage CREATED/REQUESTED/DISPOSITIONED + ArtifactRef → ProposalReview/WorkItemWorkspace; runtime exclusion affects Save/Git/migration. Preserve role permissions, exact patch, no normalization. | SD03/04; T03/T04/T05; P02/P03/P10 |
| M03 E06/E07/E20 | Durable-decision-only feedback drops ordinary causal input; multiple settled turns already permitted, historical second settlement unknown (C03.03–05/C04.03/C05.01/03). | stageDecisionEvidence → committed question/input, final, proposal/disposition → stagePrompt → provider; ActivityComposer consumes exact trigger. Preserve distinct durable coverage, no chat authority or mechanical inference of semantic coverage. | SD05/06; T04/T05; P01/P03/P05 |
| M04 E08/E09/E13/E15/E19/E28/E31/E37/E38 | Full material/attempt identity incomplete before input and result settlement; R3 selection and stale-owner path inconsistent (C03/C04.05/C05/C06). | stageMaterialIdentity/authority → exact Run, STAGE_STARTED link, offered ArtifactRef, currentness → start/input/settlement/reconcile → Readiness/Activity/WorkItemWorkspace. Preserve independent R3 and immutable history; linked Continue vs independent Start. | SD04–07; T04/T05; P01/P03/P05/P10 |
| M05 E12/E17/E18/E21/E22/E23/E24/E25/E27/E34/E39/E43/E44 | Task-local/aggregate settlement (including unreacted failure event and initial admission refusal and pre-Run continuation blocker), failure/recovery, cancellation and dispatch use inconsistent ownership or precomputed state (C03.07/C06.04/C07/C08.03–04/C10.04). | execution/core + coordinator/sqlite → signed Approval/task/Run/events → aggregate/current attention/Queue/ExecutionWorkspace. Preserve role/budget/QA lineage and exact candidate rounds; reject stale owners before effects. E44 also traces canonical event branches through shared role policy to productive/FORMAT_REPAIR schema and independent role admission. | SD04/07; T04/T05; P04/P05/P06/P07/P10 |
| M06 E32/E41 and F03 preservation | Gate definition/launch and controlling proof lack signed owner fence; checkpoint/repair/QA evidence content incomplete (C07.03–06/C08.01/03–05). At d3b14a150f91, authority.ts:319–381 selects stage manifest refs/task refs and patterns but omits actual signed document declarations and transitive refDependencies; :768–821 resolves those for current stage only, and :1470–1579 hashes full material but not selected projection. execution.ts:181 renders mutable ordinary task despite immutable hash. SD07 specifies retained V3/current V4 selection; T03.1 supplies committed-tree entry proof for T04.5/P06 (audit E40), with complete signed membership, exact prompt/hash and full protection. | signedManifestForClosure/verification shell → exact gate result, candidate/failure/QA event + EvidenceRef → executionPrompt/reviewerInputs → role-limited result → V0–V7/Acceptance. Preserve checkpoint/independent proof, distinguish evidence from authority. | SD07; T03/T04; P06/P07/P10 |
| M07 E26/E30/E40 | Inconsistent retained model/method/Approval identity, historical evidence and affected-work selection (C01.05–06/C03.02/C07/C08/C10.03). | agent-instructions/run root/reference/turn evidence → opencode admitted readback/capture → historical GET/WorkItemContext/Settings readiness. New selection only at genuine new admission; preserve formats and no invented legacy selection. | SD07; T04/T05/T06; P06/P08 |
| M08 E29/E33/E42 | Live settings/account/migration use cold/global effects and unscoped reconcile; partial tree compensation and post-reconciliation rollback unsafe (C01.04/07/08/C02/C10.02). | settings/account/runtime guards → manifest/DB source path/tree bytes → shell/project-config/source inspection → Settings/Queue/readiness/current artifact. Preserve other-root work, historic refs and manifest sole root authority; prove commit before ordinary source effects, retain committed effects on incomplete convergence and refuse mixed projections. | SD07; T04/T05/T06; P08/P10 |
| M09 E11/E14 | Direct-command/isolated proof not continuous rendered human/AI workflow; constructed F06 evidence, FIFO registry correlation, single-task/missing matched-control evidence, exact-model request trace and standalone-report acceptance defects (audit E14/§3.4). | Existing case inventory, Drive scenario/controller/wrapper, packaging, instruction resolution test, runner and report owners → actual browser/daemon/provider effects and immutable evidence → PLAN §5/independent QA, preserving earlier D02.2/D05.6. Preserve narrower cases; no seeded/injected successor. | SD08; T07–T10; P01–P10 |

R2 owns functional dispositions; DESIGN owns realization; PLAN §§2–5 own implementation and proof. Use audit §3.3 and this crosswalk for source-boundary evidence. Original E04/E06 incident lineage remains unidentified (audit §2); actual forced interleavings and provider availability require executable proof. Preserve source facts at their evidence owner, not a second design or status register.
