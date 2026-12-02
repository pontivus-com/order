---
{
  "formatVersion": 1,
  "id": "work_1b6f557c-689e-4f51-9b20-7e9bbd7a3e05",
  "projectId": "order",
  "concernIds": [
    "core",
    "daemon",
    "foundation",
    "shell",
    "ui",
    "verification"
  ],
  "schemaId": "change-v2"
}
---
# Order 0.6.0 post-UAT — parallel execution, context efficiency and workflow configuration

<!-- Order template: change-intake-v2; authority: GW-DOC-WORK-ITEM-DOCUMENT-SYSTEM-V2, GW-DOC-WORK-LIFECYCLE-V1 -->

## Requested outcome

Operator-requested factory capability: parallel implementation remains an intended 0.6.0 outcome. Reassess F01–F06 against the replacement product direction in the integration boundary below; the prior design is evidence, not a preservation requirement.

Order must efficiently execute multiple approved implementation plans at the same time, and multiple independently executable tasks within each plan at the same time. Both dimensions must operate together, including across configured projects and, where safe, multiple WorkItems against the same repository. The intended outcome is correct, fast implementation and targeted remediation of approved work with minimum sufficient token expenditure; implementation must not itself become the bottleneck. Correctness, approved authority, traceability and evidence must not be traded for speed.

This intake records product intent and delivery direction. It does not constitute R2 functional design, technical DESIGN, P7 implementation authority, R3 readiness, or approval of a particular scheduling, storage, composition or UI solution.

## Current context

The original 0.6.0 campaign is [work_0f6d97bf-5c9e-4ed7-8f4c-2dd8806d4a21](../work_0f6d97bf-5c9e-4ed7-8f4c-2dd8806d4a21/work-request.md). PR #92 and pre-remediation commit `7c686470756d35a52ea5f13ffaeaef872f63b231` are provenance, not acceptance. The December 1 UAT report and revision-bound investigation establish the actual remediation inputs.

### Integrated implementation and release boundary

Operator direction (2026-12-02): withdraw the integrated F01–F06/UAT remediation implementation route and reassess 0.6.0 around the software-factory product intent. Replace the primary task-list overview with a cross-repository engineering Kanban board of WorkItems, visibly identifying each owning repository. Category-specific workflow lanes determine the working context; opening a card presents the relevant workflow-step detail view. Reuse existing step-specific screens, document/dialogue/review compositions and execution monitoring where they satisfy the revised intent; simplify their lifecycle-dependent controls rather than redesigning the entire workbench. The operator controls lane placement except for explicitly delegated automation. Cross-repository visibility does not change project authority or execution isolation. One explicit implementation authorization initiates unattended specification-bound implementation, test execution, independent QA and bounded repair iterations. Efficient use of agent context, tokens and execution capacity is a primary objective. OpenCode is the initial integration; other coding-agent CLIs are future integration candidates, not required new providers for this change. Reduce or delete lifecycle machinery that makes semantic progression decisions on the operator's behalf; preserve technical integrity, exact authority and evidence, independent verification and explicit human acceptance. The [original campaign WorkItem](../work_0f6d97bf-5c9e-4ed7-8f4c-2dd8806d4a21/work-request.md) owns the replacement change package; reconcile P2–P7 and its frozen campaign/fitness boundary before any new execution authorization. The [former integrated PLAN](../work_0f6d97bf-5c9e-4ed7-8f4c-2dd8806d4a21/uat-2026-12-01/implementation-plan.md) is investigation and proposed-solution evidence only. Preserve signed artifacts and historical pins. No production mutation, resumed remediation or public release is authorized by this direction.

### Functional outcome boundary to resolve in R2

Operator direction (2026-11-30): require application-wide best-practice workflow prompts and independently editable discipline skills for research, requirements, architecture, planning, UX/UI, engineering, DevOps, documentation and QA/QC, alongside concurrent implementation and context efficiency. Preserve independent future-work customization and actual invocation visibility. Operator direction (2026-12-01): configure the execution model of each existing LLM workflow step, independently by work category wherever assignments distinguish categories; an unconfigured step inherits the centralized default. Use the existing model-selection mechanisms and minimum necessary extension. [R2](requirements.md) owns the observable delta and exclusions; [DESIGN](solution-design.md) owns realization.

### Design and evidence owners

[R1](research.md), [R2](requirements.md), [DESIGN](solution-design.md) and [PLAN](implementation-plan.md) retain the evidence and prior F01–F06 dispositions for reassessment under the integration boundary above.

## Constraints/non-goals

Apply `GW-DOC-SYSTEMS-GOVERNANCE-PYRAMID-V1` and `GW-DOC-MINIMUM-CHANGE-V1` under the integration boundary above; preserve historical exact authority. Do not infer replacement R2/DESIGN semantics from this intake.

## Evidence/references

Resolve current canonical identifiers through current `pontivus-order.toml [refs]`. The relevant owner inventory to verify includes:

- `GW-DOC-SYSTEM-BRIEF`, `GW-DOC-PRODUCT-IDENTITY`
- `GW-DOC-SYSTEMS-GOVERNANCE-PYRAMID-V1`, `GW-DOC-MINIMUM-CHANGE`, `GW-DOC-PUBLIC-REPOSITORY-DELIVERY`
- `GW-DOC-WORK-ITEM-DOCUMENT-SYSTEM`, `GW-DOC-WORK-LIFECYCLE`, `GW-DOC-LIFECYCLE-CONTEXT`, `GW-DOC-SPECIFICATION-STANDARD`, `GW-DOC-VALIDATION-STANDARD`, `GW-DOC-PROJECT-GOVERNANCE-INTEGRATION`, `GW-DOC-INSTALLATION-READINESS`
- `GW-DOC-EXECUTION-CONTROL-PLANE`, `GW-DOC-TECHNICAL-ARCHITECTURE`, `GW-DOC-OPENCODE-INTEGRATION`, `GW-DOC-TECHNICAL-DECISIONS`, `GW-DOC-CANONICAL-CONTRACTS`
- `GW-DOC-WORKBENCH-UX`, `GW-DOC-WORKBENCH-COMPONENT-ARCHITECTURE`, `GW-DOC-WORKBENCH-THEME`

Historical investigation inputs: [UAT remediation PR #92](https://github.com/pontivus-com/order/pull/92); pre-remediation release commit `7c686470756d35a52ea5f13ffaeaef872f63b231`; original 0.6.0 WorkItem linked above. Current source and installed evidence are owned by the integrated coverage audit.
