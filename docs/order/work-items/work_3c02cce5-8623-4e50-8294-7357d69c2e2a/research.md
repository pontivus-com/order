<!-- Order template: defect-r1-v2; authority: GW-DOC-WORK-LIFECYCLE-V1, GW-DOC-LIFECYCLE-CONTEXT-V2 -->

## Observed symptom/reproduction

The exact Approval error is emitted from src/daemon/approval-authority.ts:1168-1172 when one current R3 root cannot resolve. The Readiness sentence in ui/src/ReadinessWorkspace.tsx:332-340 displays for FAILED/BLOCKED latest R3 Run without an admitted outcome and does not explain its cause.

## Proven root cause

- F1: src/daemon/proposal-publication.ts admittedProposalTuples derives an upstream R3 tuple from admittedReadinessRepairProposal, which already requires an existing matching ARTIFACT_PROPOSAL_CREATED. First proposal cannot be offered.
- F2: ReadinessWorkspace.tsx captures the RunEvent sequence before submitRunInput, then submits the old sequence to submitReadinessRepairUnlocked; submitRunInput also schedules an unwanted provider turn.
- F3: readinessRepairIsAdmitted and repairReadinessArtifact require no active Run; ordinary stage-save.ts rejects active Runs and unresolved proposals. The current UI offers Accept only on active R3 Runs.
- F4: stage-settlement.ts at AWAITING_SIGNOFF requires an existing Approval and a computable SignoffPackage, even though the pre-sign-off stage has neither when the package is stale.
- F5: repair settlement does not write the corresponding ADOPTED proposal disposition. currentUnacceptedDraftHead requires a prior ARTIFACT_PROPOSAL_ADOPTION_REQUESTED for every ADOPTED disposition. The initial corrective design did not settle one lawful intent.
- F6: coordinator.ts routes unresolved Stage Saves to ordinary recoverArtifactSaveUnlocked, which does not admit an R3 upstream document edit. proposal-publication.ts already owns one guarded, restartable proposal-adoption intent/writer. Reusing both for the same correction would be duplicate custody.
- F7: the repaired upstream conformance must bind its own repair receipt/context; a first-matching unrelated repair event, old R3 result or unresolved accepted publication must not be mistaken for current package authority.

## Producer→carrier→consumer path

Typed R3 STAGE_OUTCOME_PROPOSED.returnTarget → explicit human proposal request → first matching upstream ARTIFACT_PROPOSAL_CREATED → exact human Accept recorded as HUMAN_INPUT_RECEIVED + co-committed ARTIFACT_PROPOSAL_ADOPTION_REQUESTED → existing proposal-content writer → ADOPTED disposition, new owning-stage ArtifactRef, READINESS_REPAIR_RECORDED, repair-bound owning-stage CONFORMANCE_PASSED/dependency edges → new reviewed R3 artifact → human Advance → verified current SignoffPackage → human sign-off.

## Downstream effects/invariants

One durable proposal intent and one writer; no Stage Save for new repairs, no fabricated human phase decision or model PASS. Changed upstream material invalidates the old R3 package; an explicit same-phase new R3 attempt is admitted without owning-stage provider rerun. Pending accepted R3 document publication in Approval is a recoverable effect, not necessarily genuine stale authority.

## Governing authority

GW-DOC-SYSTEMS-GOVERNANCE-PYRAMID; GW-DOC-WORK-LIFECYCLE; GW-DOC-LIFECYCLE-CONTEXT; GW-DOC-TECHNICAL-ARCHITECTURE; GW-DOC-CANONICAL-CONTRACTS §§6, 11, 11.1, 11.2, 12, 18; GW-DOC-WORKBENCH-UX.

## Unresolved facts

The particular user's live RunEvent/persisted decision/file-hash trace is not available through this repository connection. It is incident-correlation evidence to inspect during verification, not an unmade design decision. The bounded source-level corrective behavior is fully specified downstream.

## Verdict

Demonstrated cross-owner implementation defects require one cohesive correction. No new P0–P5 architectural concern or alternate publication engine is justified.
