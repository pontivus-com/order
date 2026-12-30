---
{
  "formatVersion": 1,
  "id": "work_3fef1010-58ce-4a60-bbc3-416f353c6a72",
  "projectId": "order",
  "concernIds": ["core", "daemon", "ui"],
  "schemaId": "defect-v3"
}
---
# Workflow integrity from Research through Readiness

<!-- Order template: defect-intake-v2; authority: GW-DOC-WORK-ITEM-DOCUMENT-SYSTEM-V2, GW-DOC-WORK-LIFECYCLE-V1 -->

## Observed behavior

Order can treat a proposed Readiness correction as an authorized publication during Advance. Other paths can block the same decision because they lack the original citation material or require a live conversation.

## Expected behavior

Define executable work for publication, document validation, human decisions and workbench feedback. Keep interdependent Readiness changes in one candidate. After approval, keep corrections separate from Advance, align authoring checks with the reviewed documents, preserve valid review decisions across provider loss and display document-only Plans correctly.

## Reproduction/evidence

The [implementation plan](implementation-plan.md) traces the production paths at `3c64ca3938911d5b88416376b353aec738c0f297` against permanent Order authority. Evidence is static source inspection.

## Behavior that must remain unchanged

Preserve human control of scope, publication and phase selection, durable document history, private LOCAL requirements, independent reassessment and separate execution approval.

## Impact/context

Target Order 0.6.0 on `release/v0.6.0`. The current request defines the tasks and verification obligations. Execution requires separate approval. Exclude test changes, new environments and unrelated capabilities.
