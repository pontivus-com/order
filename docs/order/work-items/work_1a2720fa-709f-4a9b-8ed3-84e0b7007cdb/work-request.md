---
{
  "formatVersion": 1,
  "id": "work_1a2720fa-709f-4a9b-8ed3-84e0b7007cdb",
  "projectId": "order",
  "concernIds": ["core", "daemon", "foundation", "shell", "ui"],
  "schemaId": "investigation-v2"
}
---
# Deterministic lifecycle decisions across authoring, review and publication

<!-- Order template: investigation-intake-v2; authority: GW-DOC-WORK-ITEM-DOCUMENT-SYSTEM-V2, GW-DOC-WORK-LIFECYCLE-V1 -->

## Question

Where does Order depend on how a document, prompt or status is displayed to decide what it means? Which design would satisfy `GW-P1-DOD` while preserving project portability, editable narrative, explicit human decisions and reproducible approval?

## Why it matters

Requirements recommended acceptance of a proposal that Advance could not admit. The refusal repeatedly disappeared and returned. Similar dependencies could affect decisions after publication, when correcting the record is more costly.

## Known evidence/context

The [investigation](research.md) examines the reported R2 incident and production paths at `ad3ee3f41f62a6dbce51a72e2512d32ccacbaacc`. The baseline predates the clarification of `GW-P1-DOD` in this change.

## Investigation boundary

Order 0.6.0 governance and design research only. Identify the affected owners, alternatives, migration risks, decision points and evidence needed before adoption. Preserve existing repositories, runtime behavior and historical evidence. Any product, contract, conversion or implementation change requires separate delivery work.
