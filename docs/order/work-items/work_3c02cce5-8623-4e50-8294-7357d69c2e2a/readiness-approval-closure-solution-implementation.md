# R3 Readiness repair and Approval handoff — corrective solution and implementation plan

**Status:** Proposed corrective design and implementation handoff; not implemented or verified.
**Scope:** Order 0.6.0, branch release/v0.6.0; investigated at 3bc9f730f11b1003e61d5559b7cbf466233e33a2 (2026-12-27).
**WorkItem:** work_3c02cce5-8623-4e50-8294-7357d69c2e2a — follow-on correction of the existing readiness-finding handback.
**Authority:** GW-DOC-SYSTEMS-GOVERNANCE-PYRAMID; GW-DOC-WORK-LIFECYCLE; GW-DOC-WORKBENCH-UX; GW-DOC-LIFECYCLE-CONTEXT; GW-DOC-TECHNICAL-ARCHITECTURE; GW-DOC-CANONICAL-CONTRACTS §§6, 10–12, 18; GW-DOC-WORK-ITEM-DOCUMENT-SYSTEM; GW-DOC-VALIDATION-STANDARD; GW-DOC-MINIMUM-CHANGE.
**Document role:** WorkItem-specific corrective delta to the historical original solution-design.md and implementation-plan.md. It is not P0–P6 authority, a new lifecycle artifact, a second signed implementation plan, a second order-tasks carrier, a campaign gate or execution authorization. Adopt any required normative change at its existing canonical owner and integrate executable scope into the existing governed P7 artifact before implementation authorization. Do not infer campaign status from this document.

## 1. Problem and evidence boundary

An operator can enter Approval and receive "current R3 conformance is missing or stale: R3". Repeating R3 can instead result in "The review has not established readiness. Resolve the current review condition." The first string is thrown by src/daemon/approval-authority.ts:1168–1172; the second is a generic FAILED/BLOCKED presentation at ui/src/ReadinessWorkspace.tsx:332–340. The actual affected WorkItem's live RunEvents and ArtifactRefs have not been inspected: do not claim its unique incident cause is proved.

Source-level defects at the investigated revision:

- **F1 — circular first-proposal admission:** src/daemon/proposal-publication.ts admittedProposalTuples derives an upstream R3 repair tuple only from admittedReadinessRepairProposal, which itself requires an already-created matching proposal in src/core/stage-admission.ts. The first upstream repair proposal therefore lacks an independently admitted tuple.
- **F2 — non-atomic operator intent:** ReadinessWorkspace.tsx records HUMAN_INPUT_RECEIVED with submitRunInput, then submits a repair command carrying a sequence captured *before* that new event. The input schedules another provider turn; submitReadinessRepairUnlocked requires the now-stale sequence.
- **F3 — incompatible Save/Run custody:** readinessRepairIsAdmitted, repairReadinessArtifact and ordinary beginStageSave/assertSettled reject an active R3 Run or an unresolved proposal, despite the UI offering acceptance while the same R3 Run remains interactive. A narrow repair-specific Save admission and recovery must be reconciled at the current owner, not bypassed.
- **F4 — impossible pre-sign-off Approval prerequisite:** submitReadinessRepairUnlocked at AWAITING_SIGNOFF requires an existing Approval and computes a package that may already be unavailable. No Approval exists until sign-off.
- **F5 — incomplete successful-repair closure:** the current repair settlement records the new ArtifactRef and repair conformance but not the matching adopted proposal disposition; it also does not establish a demonstrably admissible fresh R3 attempt after the repair receipt.
- **F6 — conflated currentness/recovery:** computeSignoffPackage reports missing R3 output as STALE_AUTHORITY without first distinguishing unsettled accepted proposal publication; the Workbench hides distinct R3 operational/conformance failures behind one generic sentence.

These are evidence for a bounded correction, not permission to change lifecycle/product meaning.

## 2. Functional target and boundaries

The **human** owns the current phase and explicit acceptance, Return and final sign-off (GW-DOC-WORK-LIFECYCLE). The R3 provider performs independent advisory assessment against resolved current upstream material. It may identify a typed RETURN_TO_* finding and propose only the exact upstream Markdown postimage authorized by GW-DOC-CANONICAL-CONTRACTS §11.2. Substantive R2/DESIGN/PLAN decisions still belong to their owning phase and require explicit human Return. A provider outcome, review PASS/FAIL, conformance event or chat message alone never changes phase.

Required observable behavior:

1. R3 exposes the precise finding, evidence, defective owner and either a repairable exact artifact or a human Return. A missing prerequisite/provider failure is not misreported as a substantive document finding.
2. For one typed, currently valid upstream finding, R3 can generate a **first** exact correction proposal without assuming an earlier repair proposal. Human inspection precedes authorization; rejection or discussion writes nothing.
3. One explicit human authorization applies at most one exact postimage to one current artifact, records immutable lineage, resolves the proposal and preserves historic sources/decisions.
4. The corrected upstream artifact becomes the current owner output without rerunning that owning stage's provider. The previous R3 assessment does not certify the changed package; a fresh independent R3 attempt is available under the existing selected R3 phase.
5. R3 acceptance selects AWAITING_SIGNOFF even if an accepted R3 document publication is still settling, as required by human-first phase semantics. Approval must distinguish that pending effect from genuine stale material, preserve history and prohibit sign-off until the exact current committed package is provable.
6. An exact valid package admits explicit human sign-off once. Execution remains forbidden on missing, changed, unsettled or uncommitted authority.

No new lifecycle stage, persisted state field, schema family, DTO, service, repair engine, proposal registry, second source authority, evaluator, translator, verification ledger, generic rollback or auto-Return.

## 3. Technical solution — existing owners only

### SD-01. First proposal from the typed finding

**Pure owner:** src/core/stage-admission.ts.

Keep admittedReadinessReturnTarget as the selector for the current same-Run typed finding. Derive the upstream proposal eligibility from that target, the current WorkItem/Run, exact persisted ArtifactRef and current base hash **without looking for ARTIFACT_PROPOSAL_CREATED**. Retain admittedReadinessRepairProposal only to select a proposal that has subsequently been emitted. The existing stage proposal tuple projection, provider-output schema and server admission must consume the same correlated role, null-layer, repositoryPath and baseSha256 facts.

**Consumers:** src/daemon/proposal-publication.ts, src/daemon/stage.ts and src/daemon/stage-prompt.ts. Do not duplicate the predicate in each consumer. Reject a stale target, foreign role/path, changed base, absent typed finding or mismatched current Run. No generic R3 permission to edit upstream documents.

### SD-02. One human-confirmed command, no provider round trip

**Contract owner:** src/core/contracts.ts and GW-DOC-CANONICAL-CONTRACTS §11.2. **Command owner:** src/daemon/stage-settlement.ts.

Narrow ReadinessRepairCommand to current R3 only, with non-null exact R3 Run id, current RunEvent and WorkItemDecision sequences, current source SHA, selected finding target, proposal id, exact postimage and human justification. Remove the client-supplied consentEventId and AWAITING_SIGNOFF-only expectedApprovalId/expectedPackageHash requirements for **new** repairs. Existing historical recorded events/receipts retain their original meaning. The request itself is the explicit operator authorization.

The daemon, under the existing single WorkItem mutation owner, validates the current exact proposal and human action, creates the real HUMAN_INPUT_RECEIVED consent event with requestEventId bound to that proposal, and binds the generated event id to READINESS_REPAIR_RECORDED. Do **not** call ordinary submitRunInput (which schedules an additional provider turn). The consent must be durable and independently identifiable on interruption. Do not treat a provider assertion as consent. Recheck exact event/decision identities before the effects and final settlement.

This is a **P6 semantic amendment**: revise §11.2 in place first; do not implement the revised consent semantics solely in the UI.

### SD-03. One guarded repair Save and complete settlement

**Effects owner:** src/daemon/artifact-commands.ts and existing src/daemon/stage-save.ts. **Orchestration:** src/daemon/stage-settlement.ts. **Admission:** src/core/stage-admission.ts.

The exact authorized R3 repair is a narrowly recognized exception to ordinary-stage Save admission, not a second writer or an unrestricted R3 Markdown PUT. Distinguish an idle interactive R3 Run from a physically active provider turn; prove no active provider, stage task, active drain, competing operator mutation, unresolved Save or conflicting proposal publication. Retire/settle the R3 producer Run at the admitted repair boundary without a fabricated STAGE_COMPLETED or R3 conformance PASS. Use the existing RunEvent/Save request to retain exact consent, target, base hash and postimage before filesystem mutation.

Reuse the guarded expected-hash Markdown writer, existing Save intent/readback and one durable SQLite settlement. On proved postimage, persist exactly once: new upstream ArtifactRef; completed Save; adopted proposal disposition referencing the new ArtifactRef; READINESS_REPAIR_RECORDED with the actual consent id; repaired upstream CONFORMANCE_PASSED and its current context/dependency edges. No edit to historical ArtifactRefs or Approvals. Recheck identity/bytes/custody before settlement.

**Crash semantics:** repair-specific recovery consumes the same durable consent and Save intent. Base still present => no claimed write; postimage present => complete only after exact readback; other bytes/mode/ownership => explicit unresolved conflict without guessing or writing again. Cover interruption after consent but before Save intent, after intent but before write, after write but before DB settlement, and after settlement but before HTTP response. Do not route an upstream R3 repair into ordinary artifact edit recovery when that path would reject its R3 owner; make the existing recovery owner recognize this exact admitted intent.

### SD-04. Repair receipt to fresh R3, then exact Approval

**Pure Run admission:** src/core/stage-admission.ts. **Run orchestration:** src/daemon/stage.ts. **Context:** src/daemon/authority.ts. **Sign-off:** src/daemon/approval-authority.ts.

A completed repair leaves the **WorkItem in R3**. Its new upstream output is selected by the existing READINESS_REPAIR_RECORDED and repair-specific conformance contract. Do not assign the corrected upstream artifact the historical owning-stage Run's stale context hash or invent a new provider Run for that owner. The current R3 assessment/output is invalid for the changed dependency set.

Use existing same-phase terminal-attempt recovery/Start semantics to admit exactly one fresh R3 Run against the repaired context, grounded in the current receipt and actual predecessor. Correct only the acceptance/entry selectors that would otherwise insist on an unconsumed earlier human phase-selection receipt; no synthetic human phase decision, second entry DAG or automatic Return. One new R3 assessment is required to evaluate the corrected package; its outcome is evidence, not an AI veto on phase advancement.

At AWAITING_SIGNOFF, first inspect existing unsettled accepted R3 publication custody. Report it as publication pending and reconcile the original exact intent under the existing proposal-publication owner. Only after that is settled should a genuinely missing/changed R3 root be classified as stale authority. Approval's existing computeSignoffPackage remains the sole package/sign-off decision owner and proves the exact R3 root, PLAN, source, transitive material, committed Git baseline, signed task structure and package hash. No alternative sign-off path, cache or conformance-PASS prerequisite.

### SD-05. Readiness/Approval attention from actual facts

**Consumer:** ui/src/ReadinessWorkspace.tsx and ui/src/WorkItemWorkspace.tsx (SignoffReview.tsx only if its existing presentation contract needs adjustment).

Replace the two-call Accept repair sequence with the one existing command and render the actual backend state: finding and owner; unresolved prompt; provider failure detail; CONFORMANCE_FAILED reason; consent/publication recovery; repaired material requiring fresh R3; or current ready material. Keep the existing single Review surface and its history; no new wizard, state machine or duplicated validation. Approval presents unsettled publication distinctly from stale material. Only a daemon-admitted action is enabled; read-only inspection never changes phase.

## 4. Implementation tasks and dependencies (P7 planning input, not a signed task block)

| Task | Exact change surface | Done when |
|---|---|---|
| T01 — canonical alignment | docs/contracts/canonical-contracts.md §11.2 and directly contradictory P3 local passages only | One owner defines R3-only consent, Save, settlement, interruption, re-review and Approval handoff; no second normative wording. |
| T02 — proposal admission | src/core/stage-admission.ts; src/daemon/proposal-publication.ts; src/daemon/stage.ts; src/daemon/stage-prompt.ts | First typed finding emits a matching first upstream proposal; foreign/stale candidates refuse. |
| T03 — command and consent | src/core/contracts.ts; src/daemon/stage-settlement.ts; ui/src/ReadinessWorkspace.tsx | One button action records exactly one consent, no submitRunInput call, no stale RunEvent sequence, no provider turn. Depends T01–T02. |
| T04 — guarded write and recovery | src/daemon/artifact-commands.ts; src/daemon/stage-save.ts; existing recovery dispatch; src/daemon/stage-settlement.ts | Proved base/postimage and single settlement/recovery across all interruption windows; no duplicate proposal/receipt. Depends T03. |
| T05 — fresh review and approval | src/core/stage-admission.ts; src/daemon/stage.ts; src/daemon/authority.ts; src/daemon/approval-authority.ts | Corrected upstream result admits a fresh R3 attempt; pending accepted R3 publication is not falsely stale; exact current package signs. Depends T04. |
| T06 — accurate presentation | ui/src/ReadinessWorkspace.tsx; ui/src/WorkItemWorkspace.tsx; optional existing SignoffReview consumer | Every real R3/Approval failure displays its owner and admissible action with no browser-derived authority. Depends T05. |
| T07 — verified closeout | specifically authorized existing focused tests; typecheck, format/lint, compiler-resolved dependency and semantic review | All §5 acceptance cases proved, focused tests small/independent, diff audited and only authorized release branch updated. Depends T02–T06. |

Work exclusively from the pinned current release/v0.6.0 head. Treat existing source as evidence under P0–P6, not as desired behavior. No broad source rearrangement, unrelated refactor or new tests absent exact operator authorization under AGENTS.md. The canonical WorkItem implementation-plan.md remains the sole executable P7 task owner; this scoped plan grants no signature or release authority.

## 5. Mandatory acceptance and negative proof

| ID | Case | Oracle |
|---|---|---|
| A01 | Current typed RETURN_TO_PLAN finding, no repair proposal yet | R3 provider receives exactly one permitted upstream proposal target and can emit a first postimage. |
| A02 | Foreign/stale target or mismatched finding | Rejected before write; no consent/receipt/phase change. |
| A03 | Human Accept on current proposal while R3 Run is idle/interactive | One actual consent event, no second provider turn, exact proposal/postimage unchanged. |
| A04 | Human Reject or normal chat | No document mutation or repair receipt; current dialogue continues through existing admission. |
| A05 | Full accepted repair | Exactly one guarded postimage, new ArtifactRef, completed Save, ADOPTED disposition, receipt and repaired upstream conformance. |
| A06 | Duplicate Accept / concurrent input, provider effect or changed base | No duplicate mutation, deterministic refusal, retained exact evidence. |
| A07 | Crash after consent, Save intent, physical write or DB settlement | Exact recovery/base/postimage classification; no fabricated success or repeated write. |
| A08 | Post-repair R3 | New R3 attempt reads corrected authority; old R3 cannot certify it; no upstream provider rerun. |
| A09 | R3 review fails/blocks for a distinct reason | Actual provider/conformance/prerequisite detail and lawful same-stage recovery or explicit Return shown. |
| A10 | R3 Accept selected; proposal publication not yet settled | AWAITING_SIGNOFF may be selected but sign-off disabled; existing publication recovery available, not false stale-R3 Return. |
| A11 | Current published package committed and unchanged | One canonical package hash and successful explicit human sign-off; exactly one Approval. |
| A12 | Missing, stale, changed or uncommitted R3/PLAN/source/material | Sign-off refuses; no Approval or execution; earliest genuine owner identified. |

Regression proofs must exercise the actual daemon/browser repair transport and repository write, not merely construct a fictional already-settled proposal and consent in a pure test. Reuse existing tests and true external API mocks; do not invent new certification frameworks or bypass the repository's explicit test-authoring authorization.

## 6. Release and documentation discipline

Read → Apply → Edit → Audit diff → Commit. Resolve and edit canonical owning clauses in place, with exact unique anchors; remove superseded/contradictory meaning in the affected owners and dependent WorkItem documents. Preserve unrelated history and immutable artifacts. Stage coordinated Git changes as blobs/tree, inspect the candidate tree and changed bytes before commit, publish only on release/v0.6.0 under a race-safe expected-head update, verify the published tree and diff. Follow AGENTS.md and the repository delivery policy; no direct master commit.

**Done means:** the actual operator can resolve an R3 finding by an authorized exact correction (or proper upstream Return), independently review the corrected package, enter Approval, sign the exact current committed package and begin authorized execution, with all negative and interrupted paths preserving human phase authority and recoverability. This document alone does not claim any implementation or test PASS.
