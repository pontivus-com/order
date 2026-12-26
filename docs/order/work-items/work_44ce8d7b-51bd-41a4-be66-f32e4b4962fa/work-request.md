---
{
  "formatVersion": 1,
  "id": "work_44ce8d7b-51bd-41a4-be66-f32e4b4962fa",
  "projectId": "order",
  "concernIds": ["foundation", "core", "daemon", "shell", "ui", "verification"],
  "schemaId": "change-v2"
}
---
# Restore canonical architectural ownership and stable workflow feedback in Order 0.6.0

<!-- Order template: change-intake-v2; authority: GW-DOC-WORK-ITEM-DOCUMENT-SYSTEM-V2, GW-DOC-WORK-LIFECYCLE -->

## Requested outcome

Resolve the verified SoC/DRY and canonical-ownership defects implicated in the intermittent Workbench error presentation and pre-Run Solution Design failure. Establish a separately reviewable, evidence-first architectural remediation design and an ordered, bounded implementation task set before touching production code. Restore consistent authority validation, human phase/recovery semantics, one canonical browser observation producer per query identity, and stable operator-facing currentness/error presentation throughout the Workbench.

The independent investigation, proposed design and task contract are in [architecture-conformance-remediation.md](architecture-conformance-remediation.md). That report is a proposal, not a signed P7 implementation package or a second authority for the existing 0.6.0 design campaign.

## Current context

On the current 0.6.0 branch the operator observed an apparent AI execution error, the message "Workflow authority observation unavailable" with "REFERENCE functional authority disposition requires a GW-* canonical owner", and an error/status element repeatedly appearing and disappearing on roughly a one-to-two-second cycle. Source review found divergent authority-validity checks, automatic stage preparation swallowing a failed attempt, overlapping browser polling, multiple Run-event query functions for one cache key, and transient observation errors entering the primary workflow notice.

The existing campaign WorkItem work_0f6d97bf-5c9e-4ed7-8f4c-2dd8806d4a21 explicitly prohibits a second PLAN or competing campaign-state register. This WorkItem is a separate, bounded architecture-conformance investigation/remediation proposal. Any 0.6.0 gate or campaign-state consequences must be recorded by their established owner, not this WorkItem.

## Constraints/non-goals

- The current canonical P1–P6 authorities remain the specification; implementation observations are defect evidence, not a product baseline.
- Preserve the human-owned phase decision and the distinction between a failed pre-Run prerequisite and an admitted failed AI Run. Do not create a conformance-gated human Advance, automatic Return, or synthetic provider Run.
- No alternate workflow state, DTO/view-model family, mapper, generic service, state-machine framework, event bus, new browser store or cosmetic timeout/debounce overlay.
- No opportunistic UI redesign, unrelated architecture refactor, provider integration change, dependency upgrade, historical v1 reinterpretation, or duplicate 0.6.0 campaign plan.
- No implementation or autonomous test-file mutation is authorized by this source document. Formal lifecycle review, current task authorization and AGENTS.md test permission remain binding.
- Initial investigations distinguish source-proved propositions from unavailable installed-runtime evidence. Do not mark live reproductions or release fitness PASS without running them.

## Evidence/references

- GW-DOC-SYSTEMS-GOVERNANCE-PYRAMID-V1; GW-DOC-LIFECYCLE-CONTEXT; GW-DOC-WORK-LIFECYCLE; GW-DOC-WORK-ITEM-DOCUMENT-SYSTEM; GW-DOC-WORKBENCH-UX-V2; GW-DOC-WORKBENCH-COMPONENT-ARCHITECTURE-V2.
- GW-DOC-TECHNICAL-ARCHITECTURE; GW-DOC-CANONICAL-CONTRACTS; GW-DOC-SPECIFICATION-STANDARD; GW-DOC-VALIDATION-STANDARD; GW-DOC-MINIMUM-CHANGE-V1; GW-DOC-AGENT-OPERATING-RULES.
- Read-only production evidence pinned to Order release/v0.6.0 commit 9a479159fc798ededef18c2d40a65fde4aea3fee; exact paths, investigated failure chains, exclusions, proposed solution and verification are recorded in the linked report.
