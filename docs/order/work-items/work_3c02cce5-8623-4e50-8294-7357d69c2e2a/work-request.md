---
{
  "formatVersion": 1,
  "id": "work_3c02cce5-8623-4e50-8294-7357d69c2e2a",
  "projectId": "order",
  "concernIds": [
    "core",
    "daemon",
    "ui",
    "verification"
  ],
  "schemaId": "defect-v2"
}
---
# Typed readiness finding handback to exact defective owner

<!-- Order template: defect-intake-v2; authority: GW-DOC-WORK-ITEM-DOCUMENT-SYSTEM-V2, GW-DOC-WORK-LIFECYCLE-V1 -->

## Observed behavior

Approval may report "current R3 conformance is missing or stale: R3". A repeated Readiness review may show "The review has not established readiness. Resolve the current review condition". These are UI/source symptoms, not evidence of the specific installation's RunEvent cause.

## Expected behavior

R3 independently assesses the exact current package. An operator can request a precise correction proposal for an admitted typed upstream finding, inspect it, explicitly authorize one guarded publication, review the corrected package again and approve only the exact current signed package. Substantive upstream decisions require explicit human Return; provider verdicts never select human phases.

## Reproduction/evidence

At investigated commit 333fd8fb3eb0dddb0ad365f6ce738cfaf99b5cfe: src/daemon/approval-authority.ts:1168-1172; ui/src/ReadinessWorkspace.tsx:332-340; detailed causal source evidence in research.md. The actual affected WorkItem's live RunEvents and filesystem material are not available in GitHub.

## Behavior that must remain unchanged

GW-DOC-WORK-LIFECYCLE human phase authority, independent final sign-off, GW-DOC-CANONICAL-CONTRACTS §§6/11/12 provenance, immutable receipts/artifacts/Approval, exact existing proposal publication and crash recovery, read-only R3 review except its narrowly consented §11.2 repair, and FCIS.

## Impact/context

Circular first-proposal admission, racing UI consent, incompatible active-Run/Stage Save guards, incorrect pre-signoff Approval prerequisites, incomplete repair disposition/re-entry and ambiguous runtime failure guidance leave the workflow dead-ended. Correct existing owners; no new workflow, store, generic editor or provider-controlled gate.
