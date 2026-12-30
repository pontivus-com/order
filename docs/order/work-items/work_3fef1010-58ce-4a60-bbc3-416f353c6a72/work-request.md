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

Document the exact causes, minimum integrated corrections and bounded regression coverage in a dedicated implementation plan. This request covers investigation and planning only.

## Reproduction/evidence

The [implementation plan](implementation-plan.md) traces the production paths at `3c64ca3938911d5b88416376b353aec738c0f297` against permanent Order authority. Evidence is static source inspection.

## Behavior that must remain unchanged

Preserve human control of scope, publication and phase selection, durable document history, private LOCAL requirements, independent reassessment and separate execution approval.

## Impact/context

Target Order 0.6.0 on `release/v0.6.0`. No product changes, live workflow operations, test changes or new environments are authorized by this request.
