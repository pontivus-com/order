---
{
  "formatVersion": 1,
  "id": "work_83ffd7f3-4de3-434f-8e23-0593c772127b",
  "projectId": "order",
  "concernIds": ["core", "daemon", "foundation", "shell", "ui"],
  "schemaId": "change-v3"
}
---
# Trace Order decisions from intake through verified completion

<!-- Order template: change-intake-v2; authority: GW-DOC-WORK-ITEM-DOCUMENT-SYSTEM-V2, GW-DOC-WORK-LIFECYCLE-V1 -->

## Requested outcome

Specify one design for the entire workflow. Identify which facts belong in each portable document and how the same facts support Research, Requirements, Design, Plan, Readiness, sign-off, execution, independent verification, QA and terminal inspection. Trace changes, returns and interruption recovery without introducing competing owners.

## Current context

The [investigation](../work_1a2720fa-709f-4a9b-8ed3-84e0b7007cdb/research.md) traced a Requirements refusal and unstable feedback. The [solution design](solution-design.md) evaluates the workflow at `8cf29896a677e0ef14b1b92fcdf0f13a738c09cc` against `GW-P1-DOD`, `GW-P1-SOC` and `GW-P1-DRY`. It covers document consumers, evidence of a complete review and the transition between formats.

## Constraints/non-goals

Design study for Order 0.6.0. Preserve local Git ownership, human review, exact evidence, explicit consent and historical approvals. No authorization to implement, convert a project, approve a package or run work. The proposal does not advance the investigation or claim accepted Requirements.

## Evidence/references

Evaluate against `GW-DOC-WORK-ITEM-DOCUMENT-SYSTEM`, `GW-DOC-MARKDOWN-WORKBENCH`, `GW-DOC-WORK-LIFECYCLE`, `GW-DOC-TECHNICAL-ARCHITECTURE` and `GW-DOC-CANONICAL-CONTRACTS`. Account for both delivery kinds and the terminal Investigation and Audit paths.
