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

Operator direction (2026-11-30): establish parallel implementation as a mandatory foundational addition to the official Order 0.6.0 implementation scope. Retain the separate WorkItem's functional requirements and technical design; delivery follows the integrated route below.

Order must efficiently execute multiple approved implementation plans at the same time, and multiple independently executable tasks within each plan at the same time. Both dimensions must operate together, including across configured projects and, where safe, multiple WorkItems against the same repository. The intended outcome is correct, fast implementation and targeted remediation of approved work with minimum sufficient token expenditure; implementation must not itself become the bottleneck. Correctness, approved authority, traceability and evidence must not be traded for speed.

This intake records product intent and delivery direction. It does not constitute R2 functional design, technical DESIGN, P7 implementation authority, R3 readiness, or approval of a particular scheduling, storage, composition or UI solution.

## Current context

The original 0.6.0 campaign is [work_0f6d97bf-5c9e-4ed7-8f4c-2dd8806d4a21](../work_0f6d97bf-5c9e-4ed7-8f4c-2dd8806d4a21/work-request.md). PR #92 and pre-remediation commit `7c686470756d35a52ea5f13ffaeaef872f63b231` are provenance, not acceptance. The December 1 UAT report and revision-bound investigation establish the actual remediation inputs.

### Integrated implementation and release boundary

Operator direction (2026-12-02): implement and verify F01–F06 and the December 1 UAT remediation together. The earlier sequential predecessor-acceptance and historical combined-application benchmark prerequisites are superseded. Use the [integrated implementation plan](../work_0f6d97bf-5c9e-4ed7-8f4c-2dd8806d4a21/uat-2026-12-01/implementation-plan.md) as the sole execution, scope and verification owner on `release/v0.6.0` under GW-DOC-PUBLIC-REPOSITORY-DELIVERY. Preserve the original signed artifacts, retained authority and substantive acceptance obligations. Do not manufacture a native Approval or claim predecessor acceptance. Public release requires the applicable exact integrated verification, installation and human acceptance.

### Functional outcome boundary to resolve in R2

Operator direction (2026-11-30): require application-wide best-practice workflow prompts and independently editable discipline skills for research, requirements, architecture, planning, UX/UI, engineering, DevOps, documentation and QA/QC, alongside concurrent implementation and context efficiency. Preserve independent future-work customization and actual invocation visibility. Operator direction (2026-12-01): configure the execution model of each existing LLM workflow step, independently by work category wherever assignments distinguish categories; an unconfigured step inherits the centralized default. Use the existing model-selection mechanisms and minimum necessary extension. [R2](requirements.md) owns the observable delta and exclusions; [DESIGN](solution-design.md) owns realization.

### Design and evidence owners

[R1](research.md) retains revision-bound evidence; [R2](requirements.md) and [DESIGN](solution-design.md) own F01–F06 outcomes and realization. The [earlier PLAN](implementation-plan.md) retains A01–A05 traceability only; the integrated PLAN owns current implementation and testing.

## Constraints/non-goals

Apply `GW-DOC-SYSTEMS-GOVERNANCE-PYRAMID-V1`, `GW-DOC-TECHNICAL-ARCHITECTURE` and `GW-DOC-MINIMUM-CHANGE-V1` within the integrated release boundary. No public release or version change is authorized here. R2 owns functional exclusions; DESIGN owns technical alternatives.

## Evidence/references

Resolve current canonical identifiers through current `pontivus-order.toml [refs]`. The relevant owner inventory to verify includes:

- `GW-DOC-SYSTEM-BRIEF`, `GW-DOC-PRODUCT-IDENTITY`
- `GW-DOC-SYSTEMS-GOVERNANCE-PYRAMID-V1`, `GW-DOC-MINIMUM-CHANGE`, `GW-DOC-PUBLIC-REPOSITORY-DELIVERY`
- `GW-DOC-WORK-ITEM-DOCUMENT-SYSTEM`, `GW-DOC-WORK-LIFECYCLE`, `GW-DOC-LIFECYCLE-CONTEXT`, `GW-DOC-SPECIFICATION-STANDARD`, `GW-DOC-VALIDATION-STANDARD`, `GW-DOC-PROJECT-GOVERNANCE-INTEGRATION`, `GW-DOC-INSTALLATION-READINESS`
- `GW-DOC-EXECUTION-CONTROL-PLANE`, `GW-DOC-TECHNICAL-ARCHITECTURE`, `GW-DOC-OPENCODE-INTEGRATION`, `GW-DOC-TECHNICAL-DECISIONS`, `GW-DOC-CANONICAL-CONTRACTS`
- `GW-DOC-WORKBENCH-UX`, `GW-DOC-WORKBENCH-COMPONENT-ARCHITECTURE`, `GW-DOC-WORKBENCH-THEME`

Historical investigation inputs: [UAT remediation PR #92](https://github.com/pontivus-com/order/pull/92); pre-remediation release commit `7c686470756d35a52ea5f13ffaeaef872f63b231`; original 0.6.0 WorkItem linked above. Current source and installed evidence are owned by the integrated coverage audit.
