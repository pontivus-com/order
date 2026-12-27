<!-- Order template: defect-design-v2; authority: GW-DOC-LIFECYCLE-CONTEXT-V2, GW-DOC-TECHNICAL-ARCHITECTURE-V2 -->
# Solution design — R3 Readiness repair and Approval closure

**Status:** Current corrective DESIGN for this WorkItem; implementation and sign-off not yet verified. Canonical P3: GW-DOC-WORK-LIFECYCLE and GW-DOC-WORKBENCH-UX. Canonical P4: GW-DOC-TECHNICAL-ARCHITECTURE. Canonical P6: GW-DOC-CANONICAL-CONTRACTS §§6, 11–12, 18. Requirements and investigation are in the same WorkItem directory. This file is the only current WorkItem solution design.

## 1. Architectural decision

Use the existing ARTIFACT_PROPOSAL_ADOPTION_REQUESTED intent and proposal-content publisher as the **one** durable R3 repair write path. The historical repairReadinessArtifact Stage Save writer is redundant and must be retired after callers migrate. Ordinary stage Save and its recovery are unaffected. There is no new state, event tag, table, DTO, service, lifecycle or publication engine. Pure admission lives in core; daemon owns orchestration/transaction boundaries; current shell performs guarded publication; browser renders admitted facts.

The R3 reviewer cannot make a new P2/P3/P4/P5 decision. A typed finding allows only one exact human-authorized correction to the existing named upstream artifact; a substantive decision goes through explicit human Return. A review/AI conformance outcome is evidence and never chooses or vetoes a human phase.

## 2. Exact productive protocol

| Step | Current authority and action | Persisted result and refusal |
|---|---|---|
| S0 Finding | Current R3 Run has admitted STAGE_OUTCOME_PROPOSED RETURN_TO_* with exact returnTarget owner, findingId, upstream ArtifactRef id, role/path/hash. | Advisory finding only; no phase decision or publication. |
| S1 Request | Human explicitly requests a correction proposal for that finding in the **same R3 Run** using normal chat. A competing pending R3 draft/adoption must first be rejected/settled. | Ordinary HUMAN_INPUT_RECEIVED triggers one provider turn; it is not publication consent. |
| S2 First proposal | Pure core derives eligibility from S0 finding and current target/bytes, not a prior proposal. One tuple flows to prompt, provider schema, server validation and applicability. | Provider emits one ARTIFACT_PROPOSAL_CREATED with the exact upstream role/null layer/path/base and full UTF-8 content. First supersedesProposalEventId=null. Stale/foreign/competing heads refused. |
| S3 Review | UI shows exact proposed bytes and derived diff, plus Accept/Reject. Discussion is ordinary chat; Reject records REJECTED, then the operator may request a new proposal using the same admitted R3 Run. | Neither discussion nor Reject writes a document or repair receipt. |
| S4 Consent and custody | Accept sends **one** POST /api/work-items/:id/readiness-repair. Input: expectedStage=R3, exact non-null expectedRunId, expectedRunEventSequence, expectedDecisionSequence, expectedSourceSha256, exact target/proposal id/content and nonblank justification. Under one existing WorkItem mutation owner and one repository path claim, core validates current active-but-idle R3 Run, current unaccepted head, exact content/base/mode, no unsettled other effects. | In ONE SQLite transaction append real HUMAN_INPUT_RECEIVED naming the proposal immediately followed by ARTIFACT_PROPOSAL_ADOPTION_REQUESTED with baseGitMode, postimageSha256, stageDecisionEventId=null. These belong to the proposal's R3 Run. No submitRunInput, provider turn, client-supplied consent id, Approval/package guard, Stage Save intent or phase mutation. |
| S5 Publish | Existing adoption/content writer uses exact intent, original postimage, mode, base CAS, staged durability and readback. | Base proved => publish once. Postimage already proved => settle without republishing. Other bytes/type/mode or missing proof => retained conflict, no guess. |
| S6 Settle | Reprove consent→intent and postimage; compute current repaired upstream context and exact dependencies. | ONE DB transaction: new immutable upstream ArtifactRef; ADOPTED proposal disposition; READINESS_REPAIR_RECORDED (findingId, owner, new artifact/hash, proposalEventId, real consentEventId, justification); owning-stage CONFORMANCE_PASSED with that receipt id and nonempty repair evidence; dependency edges; retire superseded R3 Run. Remain R3/ACTIVE. No fabricated STAGE_COMPLETED, R3 PASS, upstream provider Run or human phase decision. |
| S7 Re-review | The latest applicable repair receipt selects the repaired upstream ArtifactRef by matching current bytes and exact conformance context. Old R3 review material becomes stale. | Existing explicit same-phase START_NEW_STAGE_ATTEMPT on the terminal R3 predecessor is admitted using the original human R3 phase-selection epoch. New R3 assistance sees repaired material; no upstream rerun or automatic human decision. |
| S8 Approval | Human ACCEPT selects exact current reviewed R3 ARTIFACT or PROPOSAL, independently of AI PASS. | AWAITING_SIGNOFF/ACTIVE remains selected while accepted R3 publication settles. Reconcile original accepted intent before classifying absence as genuinely stale. Sign-off remains disabled until PLAN/R3/source/material and Git committed baseline are exactly proved. |

### Exact event and authority invariants

1. The **proposal request** (S1) and **publication authorization** (S4) are distinct human acts. Only S4 grants mutation permission; provider text alone never does.
2. Single same-R3-Run causal order: ARTIFACT_PROPOSAL_CREATED < HUMAN_INPUT_RECEIVED(requestEventId=proposal.id) < ARTIFACT_PROPOSAL_ADOPTION_REQUESTED < ARTIFACT_PROPOSAL_DISPOSITIONED/ADOPTED. Consent and intent are adjacent and co-committed. stageDecisionEventId=null means §11.2 separate human consent, **not** generic null permission. Recovery proves exact prior consent/postimage/typed finding.
3. currentUnacceptedDraftHead must select one unaccepted current proposal. The existing helper admittedReadinessRepairProposal must not pick a rejected/superseded first historical proposal. First proposal eligibility uses only typed finding, current source bytes and human request. No rival R3 draft head.
4. After successful repair, no new STAGE_SAVE_REQUESTED is issued. The existing proposal adoption intent is the **only** durable physical write owner. src/daemon/artifact-commands.ts removes redundant repairReadinessArtifact; ordinary Save code remains intact.
5. READINESS_REPAIR_RECORDED selects the new owning-stage artifact but is **not** a new human stage decision epoch. Fresh R3 admission must identify original current STAGE_DECISION_RECORDED plus terminal predecessor despite the latest receipt being a repair. The repaired contextHash is selected by matching **that exact repairReceiptEventId**, not the first unrelated repair evidence.
6. AWAITING_SIGNOFF with unfinished accepted R3 publication is an incomplete effect, not proof of material staleness. Recovery preserves the selected phase and never fabricates AI conformance. Genuine stale material identifies the earliest owning stage; the human alone Returns. Uncommitted current material requires the normal documentation commit, not a redundant review.

## 3. Interruption, race and negative closure

| Window | Required result |
|---|---|
| C0 Before co-committed consent+intent | No consent/intention exists; proposal remains current or original error is returned, and retry is independently revalidated. |
| C1 After consent+intent, before write | Original intent and consent recover once via existing proposal reconciliation; no second request/authorization. |
| C2 After verified physical write, before DB disposition | Read back matching postimage/mode/staging and settle the original intent without re-writing. |
| C3 After complete DB settlement, before HTTP result | Return the existing exact repair receipt or typed already-settled response; no duplicate ArtifactRef, receipt, consent or mutation. |
| C4 Stale/mismatched base, foreign proposal, missing consent, inconsistent mode, another active provider, conflicting source owner | Fail closed and retain original durable conflict where applicable, without rollback by guessing or synthetic WorkItem BLOCKED/Return. |
| C5 Historical STAGE_SAVE_REQUESTED created by older repair code | Do not reinterpret as a new proposal intent. Retain original Save recovery and report an unproved historical repair Save as conflict, never silently perform a second mutation. |
| C6 Human Reject, ordinary chat or request to alter higher-layer intent | No repair write; Reject disposes current head, chat replies without publication, higher-layer material requires explicit owner Return. |

## 4. Minimum existing source allocations

| Owner | Exact source obligation |
|---|---|
| src/core/stage-admission.ts | First finding→tuple pure predicate; exact current proposal-head/consent/intent correlation; receipt-specific upstream conformance; same-phase re-entry identity. |
| src/core/contracts.ts | Narrow existing ReadinessRepairCommand to R3-only exact CAS, original postimage and justification; remove client consent/Approval/package guards for *new* repairs, retain historical receipts. |
| src/daemon/proposal-publication.ts | Admit the exact R3 upstream role in verifyStageProposalApplicability and existing adoption writer; one null-stage-decision repair consent; same durable intent reproof, postimage settlement, receipt/dependencies/recovery. No duplicated publisher. |
| src/daemon/stage-settlement.ts | Own command validation/receipt integration without nested operator locks or secondary writer; preserve ordinary human phase settlement. |
| src/daemon/artifact-commands.ts | Remove redundant new-repair Save writer after migration; preserve ordinary Markdown editor and historical Save behavior. |
| src/daemon/stage.ts; src/daemon/stage-prompt.ts | Use the same first-eligible tuple for output projection and prompt, distinguish proposal request from Accept, admit original R3 epoch's terminal same-phase new attempt. |
| src/daemon/authority.ts | Resolve matching repaired-owner receipt/conformance context and current bytes; preserve existing full source/material closure. |
| src/daemon/approval-authority.ts | Before STALE_AUTHORITY, classify unsettled accepted R3 proposal publication and return existing pending-publication diagnostic; keep computeSignoffPackage the sole signed package owner. |
| ui/src/ReadinessWorkspace.tsx; ui/src/WorkItemWorkspace.tsx | One Accept command, existing Reject/chat actions and Workbench primitives; actual PROVIDER_FAILED, PRODUCTIVE_INVOCATION_FAILED, CONFORMANCE_FAILED, pending publication and current material information. No UI decision owner. |

No new production module or general recovery framework. Each consumer of proposal/currentness reuses core or daemon's existing semantic owner. Compiler-resolved dependencies remain acyclic.

## 5. Verification and exit contract

| ID | Literal independent oracle | Existing public test owner |
|---|---|---|
| V01 | Typed current R3 RETURN_TO_PLAN + subsequent explicit request admits a *first* upstream proposal without a prior repair proposal; foreign/stale target refused. | tests/stage-readiness-repair.test.ts |
| V02 | Competing draft head, rejected/superseded proposal, wrong role/path/hash and historical first proposal cannot become current. | tests/stage-readiness-repair.test.ts |
| V03 | One Accept creates one real consent + proposal intent and **no provider turn or Stage Save**; Reject/chat has no write. | tests/workflow-browser-journey.test.ts |
| V04 | One new upstream ArtifactRef, ADOPTED disposition, receipt, matching repair-bound conformance/dependencies, no owning-stage Run or fabricated R3 PASS. | tests/stage-readiness-repair.test.ts (pure) and tests/workflow-r3-signoff-return.test.ts (actual daemon) |
| V05 | C0–C3 process interruption/duplicate command recovers the original intent exactly once. | tests/stage-publication-recovery.test.ts |
| V06 | Changed postimage/mode/base, stale sequence, missing exact consent, foreign or busy effect refuses without mutation. | tests/stage-publication-recovery.test.ts |
| V07 | Repeated repairs match each own receipt/context; fresh same-phase R3 reads corrected upstream material without another owner Run/phase decision. | tests/workflow-r3-signoff-return.test.ts |
| V08 | Current human-reviewed R3 accepted independently of model PASS; prior R3 review no longer authorizes changed material. | tests/workflow-r3-signoff-return.test.ts |
| V09 | Pending accepted R3 publication retains Approval phase and cannot sign; after exact recovery current committed package signs once. | tests/workflow-r3-signoff-return.test.ts |
| V10 | Genuine stale/changed/uncommitted PLAN/R3/source refuses sign-off and preserves phase/receipts. | tests/workflow-r3-signoff-return.test.ts |
| V11 | Failed/blocked R3 shows actual classified diagnostic and admissible action; no misleading generic recovery instruction. | tests/workflow-browser-journey.test.ts |
| V12 | Ordinary Stage Save, GOVERNANCE/own-stage proposal adoption, historical data and signed execution retain original effects. | tests/stage-publication-recovery.test.ts |

Tests must obey GW-DOC-VALIDATION-STANDARD §6.1 size/literal-oracle rules, with true external-boundary mocks only. AGENTS.md forbids modifying any test without a **current user prompt explicitly naming that exact file and target behavior**; listing them here does not authorize test edits.

## 6. Functional Pyramid and approval

P0/P1: one human authority owner, one proposal writer, one artifact and conformance meaning. P2/P3: REFERENCE dispositions, no new product decision. P4: core pure/daemon orchestrated/shell effects/UI presentation. P5: no new ADR. P6: exact §11.2 consent and one durable adoption intent. P7: one canonical implementation-plan.md and one cohesive signed task. P8: exact behavioral oracles, actual checks, independent review and final human sign-off, not a green typecheck by assertion.

**Design questions: none.** The inaccessible incident-specific RunEvent history is diagnostic evidence, not a choice deferred to implementers. No execution, test edits, human stage advance, R3 PASS or Approval is implied by this documentation.
