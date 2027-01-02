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

Specify one design and its associated implementation tasks for Order 0.6.0. Use installation-local SQLite as the sole authority for WorkItem identity, originating intent and immutable JSON revisions. Identify which facts each stage owns and how they support Research, Requirements, Design, Plan, Readiness, sign-off, execution, independent verification, QA and terminal inspection. Trace changes, returns and interruption recovery without introducing competing owners.

## Current context

The [investigation](../work_1a2720fa-709f-4a9b-8ed3-84e0b7007cdb/research.md) traced a Requirements refusal and unstable feedback. The [solution design](solution-design.md) identifies affected consumers and the conflicts with current product and functional authority. The [draft plan](implementation-plan.md) sequences adoption and the proposed implementation.

## Constraints/non-goals

Keep local Git authoritative for code, the project manifest and permanent project authority. A clone alone will no longer recover the queue. Require a recovery path for the new state and preserve predecessor evidence and approvals without shipping legacy readers or conversion code. Preserve human review and explicit consent. This request covers design and planning only. It does not adopt permanent requirements, authorize implementation or conversion, approve a package or advance the investigation.

## Evidence/references

Evaluate the change against `GW-DOC-SYSTEMS-GOVERNANCE-PYRAMID-V1` and the [affected authorities](solution-design.md#decisions-required-before-implementation). Account for both delivery kinds and the terminal Investigation and Audit paths.
