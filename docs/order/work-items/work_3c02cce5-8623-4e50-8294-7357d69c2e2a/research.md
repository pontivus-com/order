<!-- Order template: defect-r1-v2; authority: GW-DOC-WORK-LIFECYCLE-V1, GW-DOC-LIFECYCLE-CONTEXT-V2 -->

## Observed symptom/reproduction

**Order is the product being repaired. Pontivus AWB (`pontivus-awb`) is the configured project that supplied the example.** The local installation lists only Pontivus AWB as a repository root, and its database contains no configured `order` project. The `projectId` in this repository’s `work-request.md` identifies the product repository for this defect.

In Pontivus AWB’s **K8s and Infra updates** WorkItem (`work_f815f6b2-ae39-4e85-b5c8-3bf5c4545001`), decision 6 accepted R3 and decision 7 returned from AWAITING_SIGNOFF to R3. The subsequent R3 Run `run_2925c2c9-e4fb-4e46-b071-b7b9aedb0d10` ended with `PROVIDER_FAILURE`.

In Order, `src/daemon/approval-authority.ts:1168–1172` emits the Approval error when one current R3 root cannot resolve. `ui/src/ReadinessWorkspace.tsx:332–340` displays the Readiness message for a failed or blocked latest R3 Run without an admitted outcome.

## Proven root cause

Source-level findings at verified commit `57a627ddfd4ec021b2d958aacc492074d398b642` (not an installation-specific diagnosis):

- **R01 — Circular first proposal and unbound request:** `src/core/stage-admission.ts:admittedReadinessRepairProposal` requires an existing proposal, but `src/daemon/proposal-publication.ts:admittedProposalTuples` and `src/daemon/stage.ts` use it for first-proposal admission. Existing OPEN `HUMAN_INPUT_RECEIVED(requestEventId=null)` cannot distinguish ordinary discussion from a human request for cross-stage proposal capability; the current typed `STAGE_OUTCOME_PROPOSED` id provides an existing exact RunEvent reference for a dedicated user request.
- **R02 — Input/consent and rationale:** `ui/src/ReadinessWorkspace.tsx:acceptRepair` calls productive `submitRunInput`, then sends a stale sequence. `src/core/stage-admission.ts:unresolvedInputRequests`, `src/core/canonical.ts:isProviderTurnTrigger`, `src/daemon/run-history.ts:admittedProviderTurnTrigger`, `src/daemon/stage-feedback.ts:stageDecisionEvidence` and `src/core/workflow-observation.ts:deriveObservationCoherence` treat non-null input as a question/turn. The intended recovery intent has no justification field; existing `HUMAN_INPUT_RECEIVED.text` is the durable unnormalized source for that exact human rationale, but DESIGN failed to bind it.
- **R03 — Competing publication and lost guards:** `src/daemon/server.ts` calls `submitReadinessRepairUnlocked` directly; it calls `repairReadinessArtifact`, whose body owns both `withWorkItemOperatorMutation` and `withRepositoryMutation` and uses Stage Save. Removing that writer without moving guard acquisition leaves consent/publication unguarded. Existing `src/daemon/proposal-publication.ts:settleArtifactProposal` already owns the guarded cold-recovery wrapper and `adoptArtifactProposalUnlocked` the physical writer, currently refusing R3 upstream roles.
- **R04 — Incomplete durable dependency settlement:** current repair lacks original proposal ADOPTED/intent. `src/daemon/authority.ts:resolveStageContextStateWithMemo(..., false)` can return freshly generated **unpersisted** ArtifactRef ids (including Order-source material), but `artifactDependencies` references persisted ArtifactRefs by foreign key. Setting materialization true during preparation writes artifact/dependency rows before final settlement; neither supports the promised one-transaction receipt/dependency closure without explicit semantic-snapshot reconciliation.
- **R05 — Evidence not physically held:** `src/core/stage-admission.ts:repairEvidenceForReceipt` constructs a nonempty EvidenceRef without a file; `src/daemon/stage-feedback.ts` compares metadata only. Existing `src/daemon/run-evidence.ts:writeRunEvidence/readEvidenceRef` and `src/shell/runtime.ts:writeRunEvidenceBytes` supply the correct physical custody.
- **R06 — Current versus historical proposal and repaired-owner precedence:** `repairedStageContextHash` selects a first repair hash, `src/daemon/authority.ts:repairCompletionForOwner` scans R3 Runs separately and `humanAcceptedStageArtifact` accepts bytes without physical conformance. Additionally `src/daemon/stage-feedback.ts:stageDecisionEvidence` validates earlier upstream proposals using one currently selected repair proposal, conflating lawful historical qualification with present actionable-head eligibility after rejection/revision.
- **R07 — Repair receipt displaces human R3 epoch:** `src/core/stage-admission.ts:stageRunBelongsToHumanDecision` and `src/daemon/stage.ts:stageStartEntry` use the latest WorkItemDecision even when it is a non-phase repair receipt. Fresh R3 can be refused.
- **R08 — Repair observation and missing consumers:** `src/core/workflow-observation.ts:artifactHasCurrentStageConformance` expects the upstream owner's Run but repair conformance belongs to R3; `src/daemon/coordinator.ts` duplicates repair inspection. The planned history-aware `isProviderTurnTrigger` contract also has omitted callers: `src/installer/legacy-conversion.ts` (retained provider provenance) and `ui/src/WorkItemContext.tsx` (selected-turn evidence). `src/daemon/server.ts` is the omitted guarded transport caller.
- **R09 — Approval classification:** `src/daemon/approval-authority.ts:computeSignoffPackage` reports missing/stale R3 before distinguishing unfinished accepted R3 publication; Readiness UI uses generic failed-review text.
- **R10 — Inadmissible/insufficient behavior gate:** the previous documentation commit introduced `pontivus-order.toml [verification.r3-repair-behavior]`, which joins four complete test files. `AGENTS.md` §Engineering and targeted testing expressly prohibits joined regressions and grants no final-gate exception. Existing tests also lack V01–V12 behavior, and the signed proof target cannot be accepted merely because the gate id exists; test edits require exact current user authorization.
- **R11 — P3 ownership contradiction:** Workbench §6.1/§20/`GW-FR-207` prohibit all cross-stage proposals while the lifecycle and P6 §11.2 authorize one qualified R3 correction.

## Producer→carrier→consumer path

The affected existing chain is: exact R3 typed finding → explicit human input bound to that finding's event id (ordinary discussion remains null) → first eligible tuple → provider CREATED → exact draft-head review → nonproductive consent + one adoption intent → existing postimage writer → physical Run evidence → ADOPTED/ArtifactRef/repair receipt/conformance/dependencies/Run settlement → repaired-owner currentness → fresh R3 → independent human Advance → accepted R3 publication recovery → exact committed sign-off. `src/core/provider-contract.ts`, `src/daemon/stage-prompt.ts`, `src/daemon/run-history.ts`, `src/daemon/stage-feedback.ts`, `src/core/workflow-observation.ts` and `ui/src/WorkItemWorkspace.tsx` are material consumers, not replacement owners.

## Downstream effects/invariants

One human phase owner, one adoption intent and physical writer, real original-R3-Run evidence, latest applicable owning-stage receipt with matching conformance/context/dependencies, and no resurrected old R3. Preserve ordinary authoring, Stage Save and historical encodings. No new repair state, second evidence model, nested mutation guard, upstream provider Run or synthesized phase/PASS.

## Governing authority

GW-DOC-SYSTEMS-GOVERNANCE-PYRAMID; GW-DOC-WORK-LIFECYCLE; GW-DOC-LIFECYCLE-CONTEXT; GW-DOC-TECHNICAL-ARCHITECTURE; GW-DOC-CANONICAL-CONTRACTS §§6, 11, 11.1, 11.2, 12, 18; GW-DOC-WORKBENCH-UX.

## Unresolved facts

The observed decisions and Run history establish the sequence of events. They do not establish which source defect, if any, caused the reported Approval error or the provider failure. The exact material and file hashes at the time of the error remain unverified.

## Verdict

R01–R11 require coordinated corrections at the existing P3/P4/P6 owners and P7 forecast. The joined behavioral gate remains retired; the subsequent exact-identity P7 gate declarations and criterion bindings are proposed proof contracts, not executed tests. Independent P7 verification-design/feasibility assessment and native R3/human acceptance are pending; eight prospective tests still require separate test-edit authorization and later P8 execution evidence, not pre-signoff test passage. No new P0/P1 rule, P2 product decision, lifecycle stage, ADR, publication engine or persisted evidence model is warranted.

