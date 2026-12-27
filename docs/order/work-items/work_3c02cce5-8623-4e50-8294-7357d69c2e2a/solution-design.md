<!-- Order template: defect-design-v2; authority: GW-DOC-LIFECYCLE-CONTEXT-V2, GW-DOC-TECHNICAL-ARCHITECTURE-V2 -->
# Solution design — R3 Readiness repair and Approval closure

**Status:** Current corrective DESIGN for this WorkItem; implementation and sign-off not yet verified. Canonical P3: GW-DOC-WORK-LIFECYCLE and GW-DOC-WORKBENCH-UX. Canonical P4: GW-DOC-TECHNICAL-ARCHITECTURE. Canonical P6: GW-DOC-CANONICAL-CONTRACTS §§6, 11–12, 18. Requirements and investigation are in the same WorkItem directory. This file is the only current WorkItem solution design.

## 1. Architectural decision

Use the existing ARTIFACT_PROPOSAL_ADOPTION_REQUESTED intent and proposal-content publisher as the **one** durable R3 repair write path. The historical repairReadinessArtifact Stage Save writer is redundant and must be retired after callers migrate. Ordinary stage Save and its recovery are unaffected. There is no new state, event tag, table, DTO, service, lifecycle or publication engine. Pure admission lives in core; daemon owns orchestration/transaction boundaries; current shell performs guarded publication; browser renders admitted facts.

The R3 reviewer cannot make a new P2/P3/P4/P5 decision. A typed finding allows only one exact human-authorized correction to the existing named upstream artifact; a substantive decision goes through explicit human Return. A review/AI conformance outcome is evidence and never chooses or vetoes a human phase.

## 2. Exact productive protocol

| Step | Existing decision/effect owner | Exact required outcome |
|---|---|---|
| S0 Finding | `admittedReadinessReturnTarget` over the current original R3 Run | Only typed `STAGE_OUTCOME_PROPOSED RETURN_TO_*` with exact finding/owner/ArtifactRef/role/path/base hash may authorize an upstream proposal *request*. No human phase selection. |
| S1 Request | Ordinary OPEN `submitRunInput`, `admittedProposalTuples`, `src/core/provider-contract.ts` | Subsequent explicit human request in the **same R3 Run** invokes a provider turn. The first proposal tuple must be derived from the finding/current proven bytes, not `admittedReadinessRepairProposal` (which needs an existing CREATED). Prompt, schema, complete-batch admission and later applicability use that one tuple. |
| S2 Review | Current unsuperseded draft head and existing Workbench proposal review | One upstream `ARTIFACT_PROPOSAL_CREATED` with exact role/null layer/path/base, full original `content` and `supersedesProposalEventId=null` for the first proposal. A later revision supersedes only the current head. Reject/discussion cannot publish. |
| S3 Consent | `POST /api/work-items/:id/readiness-repair` and pure core admission | Strict R3-only pre-consent CAS: non-null Run, exact event/source/decision sequences, typed finding, current proposal head, exact original postimage, current source bytes/mode, nonblank justification, no active provider/undrained effect. Inside one existing WorkItem mutation guard and one target-path claim, **one SQLite transaction** appends same-R3-Run `HUMAN_INPUT_RECEIVED(requestEventId=proposal.id)` immediately before `ARTIFACT_PROPOSAL_ADOPTION_REQUESTED(stageDecisionEventId=null, baseGitMode, postimageSha256)`. No `submitRunInput`, client consent id, Approval/package precondition, stage Save or provider turn. |
| S4 Publish | `adoptArtifactProposalUnlocked` through existing guarded proposal wrapper | The same original intent controls exact postimage+mode/base, staging and durable readback. `submitReadinessRepairUnlocked` must invoke the unlocked publisher under the already-held guards; the ordinary public/reconciliation wrapper acquires guards once. Retire `repairReadinessArtifact` for new repair; retain historical Stage Save. |
| S5 Evidence | `src/daemon/run-evidence.ts:writeRunEvidence/readEvidenceRef`, existing shell writer | Write exactly `TextEncoder.encode(proposal.content)` as immutable Markdown bytes, under producing R3 Run path `readiness-repair/<proposalEventId>/<consentEventId>.md`, media type `text/markdown; charset=utf-8` and `sha256=postimageSha256`. Read back/hash-verify before any referencing conformance event. Reuse identical existing bytes only; missing/different/mode/unsafe path refuses. No evidence JSON or alternate store. |
| S6 Settle | Existing proposal-publication transaction + authority resolver | Reprove exact original consent→intent/postimage/evidence/context and co-commit new upstream ArtifactRef, ADOPTED, `READINESS_REPAIR_RECORDED`, owner-stage `CONFORMANCE_PASSED` on original R3 Run with receipt id and physical EvidenceRef, full dependency edges and terminal `CANCELLED` R3 Run. R3/ACTIVE unchanged. No upstream provider Run, STAGE_COMPLETED, synthetic R3 PASS or new phase decision. |
| S7 Re-review | `latestStageAuthorityDecision`/receipt-specific conformance resolver and existing independent-terminal stage-start branch | Select only the latest applicable owner receipt + matching original R3 conformance/output/hash/evidence/current material closure. Historical accepted outputs never substitute. Repair receipt is **not** R3 phase epoch: the original still-applicable human `STAGE_DECISION_RECORDED` selects a fresh R3 Run after terminal predecessor, with fresh context and independent evidence. |
| S8 Approval | Existing `computeSignoffPackage`/human sign-off | AWAITING_SIGNOFF with unfinished accepted R3-document publication remains selected and reports exact pending custody; GET never reconciles. Sign-off refuses pending effect or genuine changed/uncommitted PLAN/R3/source/material. Only a current human-reviewed R3 root with complete repair-bound transitive closure and matching Git baseline is signable; model PASS is not a phase prerequisite. |

### One event and authority interpretation

Ordinary non-null `HUMAN_INPUT_RECEIVED.requestEventId` answers an exact `HUMAN_INPUT_REQUESTED`. The *only* new exception is the co-committed pair in S3, selected from the same R3 proposal and immediately following adoption intent by the existing P6 §10 pure event owner. Make `src/core/canonical.ts` the one pure **pair classifier** over ordered same-Run events: it proves the consent's current proposal identity and immediately adjacent matching adoption intent, not tag/non-null id alone. Extend the existing `isProviderTurnTrigger(run, event, orderedSameRunHistory)` signature to consume that classifier; its current two-argument tag check cannot prove a pair. `src/core/stage-admission.ts` imports that pure meaning (not vice versa), and `unresolvedInputRequests`, `stageRunInteraction`, `src/daemon/run-history.ts`, `src/daemon/stage-feedback.ts`, Run recovery and coherence all consume it, avoiding a core import cycle. The pair is excluded from question/turn/replay interpretation; a missing/ambiguous pair refuses proof. Retained old history without it stays unchanged. The repair request at S1 remains ordinary productive conversation; consent at S3 is not. `currentUnacceptedDraftHead` refuses superseded/rejected historical heads; successful settlement retires the original R3 Run before explicit re-review.

For upstream authority, do not reuse `repairedStageContextHash(events)`'s first match or a first scanned R3 Run. Match the **selected latest owner receipt** by `repairReceiptEventId`, exact new artifact, conformance owner/context, original producing Run, readback-verified evidence and dependency graph. An intervening human Return/owner choice or changed bytes invalidates that receipt as current; multiple owners are resolved separately into the exact downstream closure. `humanAcceptedStageArtifact`, `resolveStageConformanceStateWithMemo`, `artifactHasCurrentStageConformance` and the coordinator must consume this shared selection, not independently infer repaired currentness. Current status is fail-closed on missing evidence even if the file hash matches.

## 3. Interruption, race and negative closure

| Window | Deterministic resolution |
|---|---|
| C0 before co-committed consent+intent | No repair publication authority; retry re-proves current proposal/head/CAS. |
| C1 after pair, before physical write | Existing §11 reconciliation uses **the original intent**; re-proves consent, current authority/base/mode and publishes once, no new consent or provider turn. |
| C2 after file write, before immutable evidence | Read back proved original postimage/mode/staging, write same deterministic producing-Run evidence, verify; do not republish. |
| C3 after evidence, before SQL settlement | Reuse exact evidence bytes/hash, re-evaluate dependent authority, finish original ADOPTED/ArtifactRef/receipt/conformance/dependency/Run transaction once. |
| C4 after SQL settlement, before HTTP response | Exact duplicate command finds the unique original pre-consent request/proposal/receipt and independently proved intent+evidence; returns original receipt without any new event. |
| C5 conflicting bytes/mode/path, missing consent/intent/evidence, changed source, stale epoch, active provider/Save, foreign or superseded proposal | Refuse without side effects where pre-intent; after intent retain original visible conflict and never synthesize rollback, another intent, R3 PASS, WorkItem BLOCKED or Return. |
| C6 rejected/revised proposal or higher-order authority change | Reject only current PENDING head; ordinary chat has no file effects; substantive decision requires explicit human Return to owner. |
| C7 historical Stage Save/intents | Retain original exact recovery/immutable event semantics; do not translate an older Save request into new repair consent or publish twice. |
| C8 accepted R3 document proposal during AWAITING_SIGNOFF | Reconcile original ordinary §11 publication before attempting package computation; GET remains read-only, reports pending when unresolved and does not classify recoverable custody as material staleness. |

For every awaited boundary, the existing daemon must re-prove WorkItem/source/Run sequences, single intent, path custody, provider drainage, latest human phase epoch and exact authority. One public wrapper acquires WorkItem/path guards; `submitReadinessRepairUnlocked` and `adoptArtifactProposalUnlocked` execute **inside** them. No nested acquisition, Stage Save, competing settlement, new persisted flag or separate recovery framework.

## 4. Minimum existing source allocations

| Owner/source | Required edit or explicit unchanged consumer |
|---|---|
| `src/core/stage-admission.ts` | Separate first finding-qualified tuple from CREATED lookup; exact nonproductive consent pairing; replace first-match repair hash with receipt-specific evidence/epoch/authority selection; fix `stageRunBelongsToHumanDecision` for non-phase receipt. |
| `src/core/contracts.ts` | Narrow current `ReadinessRepairCommand` schema to exact R3-only consent command, remove client consent id/Approval/package guards, preserve immutable older shapes. |
| `src/core/canonical.ts` | Own one exact same-Run consent/intent-pair classifier; extend `isProviderTurnTrigger` to accept complete ordered history and exclude only proven nonproductive repair consent, without importing stage admission. |
| `src/core/workflow-observation.ts` | Consume exact repaired-owner conformance and source evidence; preserve existing reached-history and independent recovery presentation. |
| `src/daemon/proposal-publication.ts` | Qualified R3 upstream tuple/applicability, original intent admission/physical writer/evidence/final settlement, one wrapper and cold reconciliation; no duplicate publication. |
| `src/daemon/stage-settlement.ts` | Integrate strict command under existing outer mutation guard; retire Stage Save repair call; link exact receipt/evidence to publisher settlement. |
| `src/daemon/artifact-commands.ts` | Retire only new `repairReadinessArtifact` writer and its nonhistorical callers; keep ordinary/historical Save recovery. |
| `src/daemon/stage.ts`; `src/daemon/stage-prompt.ts` | Same first eligibility tuple in prompt and batch projection; preserve separate productive request vs nonproductive consent; admit fresh terminal-predecessor R3 from original human epoch. |
| `src/daemon/run-history.ts`; `src/daemon/stage-feedback.ts` | Shared consent classification for provider-trigger/question/feedback reconstruction and actual evidence readback; no second event meaning. |
| `src/daemon/authority.ts` | Latest applicable repair receipt + one corresponding conformance/evidence/dependency selection, matching current bytes; no old-output fallback. |
| `src/daemon/coordinator.ts` | Recover original publication intent first; retire redundant repair-completion bypass/interpretation. |
| `src/daemon/approval-authority.ts` | Distinguish pending accepted R3 publication from genuine stale material without changing sign-off/hash ownership. |
| `ui/src/ReadinessWorkspace.tsx`; `ui/src/WorkItemWorkspace.tsx` | One repair Accept command; exact proposal and failure/recovery presentation; use existing primitives, no UI admission. |
| `src/core/provider-contract.ts`; `src/daemon/run-evidence.ts`; `src/shell/runtime.ts`; `src/daemon/server.ts` | Inspect as dependent schema/evidence/transport boundaries; reuse existing producers/writers. Edit only if a demonstrated missing boundary requires it, then forecast before implementation. |

No new production module or general abstraction. Compiler-resolved imports and all call sites decide the final physical file forecast; actual implementation must not silently broaden semantics.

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

P0/P1: one human authority owner, one proposal writer, one artifact and conformance meaning. P2: unchanged product intent. P3: targeted DELTA to GW-FR-207; other P3 REFERENCE dispositions. P4: core pure/daemon orchestrated/shell effects/UI presentation. P5: no new ADR. P6: exact §11.2 consent and one durable adoption intent. P7: one canonical implementation-plan.md and one cohesive signed task. P8: exact behavioral oracles, actual checks, independent review and final human sign-off, not a green typecheck by assertion.

**Design scope:** exact R3/publisher/evidence/epoch decisions are specified above, without an implementation worker choosing an alternative. **Readiness gate:** the current manifest does not yet declare an executable R3 behavioral verification gate and existing tests do not prove V01–V12; P7 must resolve admissible verification before sign-off. The inaccessible installation-specific trace is incident evidence, not design authority. No execution, test edits, R3 PASS, human advance or Approval is implied.
