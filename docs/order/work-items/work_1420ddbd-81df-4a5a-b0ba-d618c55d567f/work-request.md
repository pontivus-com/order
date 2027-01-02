---
{
  "formatVersion": 1,
  "id": "work_1420ddbd-81df-4a5a-b0ba-d618c55d567f",
  "projectId": "order",
  "concernIds": ["core", "daemon", "shell", "ui"],
  "schemaId": "change-v2"
}
---
# Autonomous implementation and QA after sign-off

<!-- Order template: change-intake-v2; authority: GW-DOC-WORK-ITEM-DOCUMENT-SYSTEM-V2, GW-DOC-WORK-LIFECYCLE-V1 -->

## Requested outcome

Once I sign off, Order should implement the work, run the necessary commands and tests, correct defects and finish independent QA without asking me to start each step. If execution is unexpectedly aborted or the system restarts, Order should check what was completed and continue the remaining work when the daemon runs again.

## Current context

A restart can lose an edit or interrupt a command after it changed something. Repeated interruptions should not require me to approve the same unchanged work again. Use inspection and testing to determine what still needs to happen.

## Constraints/non-goals

Keep the solution as simple as possible. Repeat work when it is safe. Avoid applying a persistent change twice. Respect deliberate cancellation and stay within what I approved. The outcome is a verified candidate. Publishing or deploying it is outside this request.

## Evidence/references

GW-P2-CONTROLLED-WORK and GW-DOC-WORK-LIFECYCLE §2.4 provide the project context. The important comparison is between an uninterrupted run and the same work interrupted before or after a change takes effect.
