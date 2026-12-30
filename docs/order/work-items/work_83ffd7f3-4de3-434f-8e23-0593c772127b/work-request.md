---
{
  "formatVersion": 1,
  "id": "work_83ffd7f3-4de3-434f-8e23-0593c772127b",
  "projectId": "order",
  "concernIds": ["core", "daemon", "foundation", "shell", "ui"],
  "schemaId": "change-v3"
}
---
# Define the data behind Order lifecycle documents

<!-- Order template: change-intake-v2; authority: GW-DOC-WORK-ITEM-DOCUMENT-SYSTEM-V2, GW-DOC-WORK-LIFECYCLE-V1 -->

## Requested outcome

Specify the proposed schema for each portable lifecycle document. Account for every fact the current documents convey, who consumes it and how to preserve decisions when a document changes. Evaluate whether a single structured record per stage is sufficient.

## Current context

The [investigation](../work_1a2720fa-709f-4a9b-8ed3-84e0b7007cdb/research.md) traced a Requirements refusal and unstable feedback. The [solution design](solution-design.md) examines the current contracts and implementation at `799a679925c6303142b7a4bffa6b9d921707cebe` against `GW-P1-DOD`.

## Constraints/non-goals

Design study for Order 0.6.0. Preserve local Git ownership, human review, exact evidence, explicit consent and historical approvals. Exclude production changes, conversion, approval and execution. The proposal does not advance the investigation or claim accepted Requirements.

## Evidence/references

Evaluate against `GW-DOC-WORK-ITEM-DOCUMENT-SYSTEM`, `GW-DOC-MARKDOWN-WORKBENCH`, `GW-DOC-WORK-LIFECYCLE`, `GW-DOC-TECHNICAL-ARCHITECTURE` and `GW-DOC-CANONICAL-CONTRACTS`. Account for both delivery kinds and the terminal Investigation and Audit paths.
