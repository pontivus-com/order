---
{
  "formatVersion": 1,
  "id": "work_b0d16a2c-367b-4258-a575-8da45d3cb805",
  "projectId": "order",
  "concernIds": [
    "ui"
  ],
  "schemaId": "change-v2"
}
---
# Remove unused alternative UI model-selection projection

<!-- Order template: change-intake-v2; authority: GW-DOC-WORK-ITEM-DOCUMENT-SYSTEM-V2, GW-DOC-WORK-LIFECYCLE-V1 -->

## Requested outcome

Remove a demonstrably unused alternative effective-model-selection calculation from the Order UI, preserving one current semantic owner and the existing observable model-selection behavior. Do not change the R3/Approval simplification task or its signed boundaries.

## Current context

At Order `release/v0.6.0` commit `78c18ca0b01df388e4c0b740ec0b52aa2a002279`, `ui/src/instruction-presentation.ts` defines and exports `resolveAssignmentModel` (around line 147), `assignmentModelChanges` (around line 170) and `affectedRetainedModelChains` (around line 193), together with supporting view/selection types. These calculate alternative inherited-default and assignment-model decisions in the browser. The active Project-effective selection is already implemented in `src/core/agent-instructions.ts:selectProjectEffectiveMethod` (around line 218), exposed through `previewProjectEffectiveMethod` and consumed by `ui/src/WorkflowsSettings.tsx`. A read-only search of the pinned production UI, daemon/core/shell/installer sources and current repository tests found no consumers of the three alternative UI helpers outside their own definitions.

This is confirmed *unused code and competing latent semantic logic*, **not evidence of a second active execution path or a demonstrated user-visible defect**. Before any deletion, independently confirm absence of current imports, dynamic references, external/export consumers and governed historical compatibility.

## Constraints/non-goals

Apply GW-P1-DRY, GW-P1-CANONICAL-OWNERSHIP, GW-P1-SOC and GW-P1-MINIMUM-CHANGE using `GW-DOC-SYSTEMS-GOVERNANCE-PYRAMID` and `GW-DOC-TECHNICAL-ARCHITECTURE`. Retain the canonical core selector and its exact Project-root/model/override precedence, active Settings preview, instruction binding, installation migration and historical evidence. If unused status remains proved, remove only the dead alternative and now-unused supporting declarations in `ui/src/instruction-presentation.ts`; do not introduce a replacement adapter, selector, state, DTO, configuration surface, dependency, compatibility layer or broad UI rewrite.

This is a **separate prospective Change**. It does not amend or authorize `APPROVAL-SIMPLIFICATION`, R3 repair, execution or any production/test/manifest modification. Apply native R1→R3 and independent task-signing/verification rules before implementation. If a legitimate consumer is found, return to the existing owner rather than deleting required behavior.

## Evidence/references

- Pinned source: `src/core/agent-instructions.ts:218–301`, `ui/src/instruction-presentation.ts:102–209`, `ui/src/WorkflowsSettings.tsx:27,228`.
- Contract: `AGENTS.md` implementation architecture and test-authoring rules; `docs/governance/systems-governance.md` P1 FCIS/SoC/DRY/minimum-change; `docs/architecture/technical-architecture.md` module cohesion/canonical decisions.
- Related but excluded: `docs/order/work-items/work_3c02cce5-8623-4e50-8294-7357d69c2e2a/implementation-plan.md` §6, whose Approval scope remains unchanged.
