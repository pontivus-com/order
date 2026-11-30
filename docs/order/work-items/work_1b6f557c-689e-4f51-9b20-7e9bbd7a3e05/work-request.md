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
# Order 0.6.0 addendum — parallel, context-efficient implementation

<!-- Order template: change-intake-v2; authority: GW-DOC-WORK-ITEM-DOCUMENT-SYSTEM-V2, GW-DOC-WORK-LIFECYCLE-V1 -->

## Requested outcome

Operator direction (2026-11-30): establish parallel implementation as a mandatory foundational addition to the official Order 0.6.0 implementation scope. Govern it as a separate Change WorkItem and release-campaign addendum, not as an extension of the existing expedited UAT defect-remediation task set and not as an optional later release feature.

Order must efficiently execute multiple approved implementation plans at the same time, and multiple independently executable tasks within each plan at the same time. Both dimensions must operate together, including across configured projects and, where safe, multiple WorkItems against the same repository. The intended outcome is correct, fast implementation and targeted remediation of approved work with minimum sufficient token expenditure; implementation must not itself become the bottleneck. Correctness, approved authority, traceability and evidence must not be traded for speed.

This intake records product intent and the dependency on the preceding UAT remediation. It does not constitute R2 functional design, technical DESIGN, P7 implementation authority, R3 readiness, or approval of a particular scheduling, storage, composition or UI solution.

## Current context

The original 0.6.0 campaign is WorkItem [work_0f6d97bf-5c9e-4ed7-8f4c-2dd8806d4a21](../work_0f6d97bf-5c9e-4ed7-8f4c-2dd8806d4a21/work-request.md). Its original signed implementation artifacts and historical evidence remain unchanged. The existing operator-directed UAT remediation is governed by [PR #92](https://github.com/pontivus-com/order/pull/92) and its dedicated functional requirements, solution design, implementation plan and coverage audit. Its T00–T11 scope and final-only verification/QA cadence remain unaffected by this intake.

The observed pre-remediation release commit is `7c686470756d35a52ea5f13ffaeaef872f63b231`. This is the **intake provenance only**, not the future implementation or design baseline. At intake, PR #92 is an open draft with outstanding final closure; do not infer resolution, acceptance or a final commit from branch names or interim source changes.

Earlier inspection found intentional global single-task admission, eligibility-only task dependencies, full approval-closure materialization for execution context, and singular Workbench execution ownership. These are investigation inputs, not desired-product definitions or claims about the eventual corrected baseline. R1 must reobserve all relevant current authority and actual producer/carrier/consumer paths after UAT closure.

### Mandatory predecessor and release boundary

1. Complete the existing UAT remediation under its own authority: all required findings resolved, permanent owners reconciled, exact-candidate technical verification and installation proof, final independent remediation QA and required operator disposition. Preserve its independent evidence and protected historical artifacts.
2. Identify the exact accepted and integrated UAT successor on the designated 0.6.0 integration branch. Prove ancestry and correspondence to the actually verified/accepted candidate, including any integration changes and required re-verification. Record the exact commit/tree, applicable current manifest/ref identities, relevant verification/QA evidence and remaining unresolved obligations in R1. A pending or unverified candidate is not an eligible design/implementation baseline.
3. Reconstruct this addendum's R1/R2/DESIGN/PLAN/R3 against that established baseline and the then-current canonical authority. Preparatory investigation and intake may be recorded now, but no final design admission, sign-off or production implementation may rely on presumed UAT closure. Revalidate affected artifacts if predecessor material changes.
4. Govern the addendum independently through the normal Change authoring and conformance stages, with its own exact scope, verification, review and approval. Do not assume that the not-yet-implemented concurrent runtime can execute its own enabling work. Use the existing separately governed repository delivery/implementation mechanism where the current runtime lacks a required prerequisite; no manufactured native approval or self-bootstrap.
5. Completion of existing UAT remediation is not final 0.6.0 product acceptance. Both the existing remediation and this addendum must satisfy their independently governed acceptance obligations, followed by exact integrated release-candidate regression/installation and explicit applicable human acceptance before public 0.6.0 delivery. Retain evidence independently; do not reopen or repeat unchanged proof without material cause.

### Functional outcome boundary to resolve in R2

Operator scope clarification (2026-11-30): start with the narrowest sufficient functional change and reuse existing capabilities. The first four material deltas are concurrent execution of approved plans and independently executable tasks within them; parallel-efficient PLAN/R3 decomposition under existing task semantics; minimum task/role context; and accurate operation in the existing Workbench. A fifth operator-directed requirement is application-wide best-practice agent instructions and discipline-specific skills, selected for each applicable existing workflow stage/role and actual work purpose, editable for future use and inspectable per exact invocation. A CHANGE may involve research, requirements, architecture, planning, UX/UI, implementation, DevOps, documentation, verification and QA/QC; WorkItem kind alone is insufficient. Strict separation: independently managed discipline skill definitions own reusable methodology; existing work categories and workflow steps own their step prompts and references/conditions selecting required skills. One-way reference from step to skill; no skill-owned workflow applicability or duplicated skill text. Require exact authored default text and assignments, one consistent four-slot proof, signed-source context selection and separate efficiency comparisons; preserve legacy evidence, exact edit conflict and submission custody. Provide separate logical Skills and Workflows management surfaces within existing Settings and read-only actual invocation inspection. Initial scope is editing shipped owned Markdown skill and step-prompt resources and workflow reference assignments (not arbitrary skill installation/creation/deletion or external Library management); managed skill text is composed by the existing Order prompt renderer, distinct from native provider capabilities. Preserve explicit per-category step assignments and shared prompt identities. Reuse existing kinds, stages, roles, concerns and signed task facts; do not create a new work-kind hierarchy. See requirements.md. Existing task/Run, dependency eligibility, immutable Approval baseline, isolated workspaces, candidate-set review, verification, recovery and authority remain the foundation. Do not add material dependency transport, generalized candidate composition, priority/quota/resource policy, new persistence or UI subsystems. A proposed extension beyond existing capability must have an exact demonstrated necessity and explicit owning-design disposition; no presumption of new schemas, migration, configuration or public API. Full integration analysis determines what to reuse or extend; it is not a mandate to modify every inspected consumer.

### Required independent document and design outputs

Use the deterministic native WorkItem document set under this directory; no additional permanent orchestration authority or parallel state register.

- **R1 / research.md:** verify the predecessor baseline and investigate the complete authority, runtime, state/contract, provider, repository isolation/composition, Workbench, migration, verification and performance boundaries, including every productive prompt/skill selection, default ownership, editing and exact invocation observation path. Establish source-supported findings, affected consumers, reusable capabilities, alternatives and actual constraints. Measure a representative serial baseline where feasible; disclose missing evidence.
- **R2 / requirements.md:** the 0.6.0 **functional design addendum**. Derive explicit functional requirements and acceptance criteria from this intake, with the required REFERENCE/DELTA/LOCAL dispositions, exact owning P2/P3 changes, UI interaction and state requirements, and non-goals. Resolve contradictions with existing product non-goals and singular execution assumptions at their owning concerns. Do not treat the corrected implementation as normative.
- **DESIGN / solution-design.md:** the separate **solution design addendum**. Resolve all affected P4/P5/P6 concerns, existing owners and dependencies; the minimum bounded admission/dispatch extension, existing session/workspace isolation, affected task-local recovery/currentness and aggregate candidate-set integrity, existing context selection, application-wide instruction/skill defaults and applicable discipline selection, exact version/custody, narrowly extended existing editing/inspection, and affected Workbench/API observation/control. Prove reuse or exact necessity at every impacted boundary; no new dependency materiality or composition system. Establish exact UX and pinned component feasibility with representative rendered states; specify positive/negative proof and rejected alternatives. Resolve every material decision before dependent code.
- **PLAN / implementation-plan.md:** the separate **implementation specification**. Produce a complete dependency-ordered task set, exact requirement/design trace, ownership and scope forecasts, required removals/replacements, protection, only affected source/test/UX implementation, architecture feedback, matched efficiency evaluation and final verification/QA. Optimize the package's own task decomposition as far as the actual admitted implementation environment permits. No native same-Approval composition or concurrent admission assumed before that capability exists.
- **R3 / readiness-review.md:** independent exact-package conformance, completeness, feasibility, architecture, context and parallel efficiency review; no unresolved material decision, unowned UI state, missing consumer, undefined proof/threshold, unverified prerequisite or impossible execution assumption may qualify for sign-off.

Canonical permanent meaning must be reconciled at the affected owning concerns in the appropriate stage and before dependent implementation or runtime consumption; retained semantic pins, existing signed artifacts and historical evidence remain independently resolvable. The addendum documents own change-specific intent, disposition and traceability only.

### Required evidence at completion

Certify actual inter- and intra-WorkItem concurrency together, existing dependency eligibility, bounded capacity/refill, isolated provider/workspace/gate effects, task-local failure/cancel/restart and approval-wide stale return, exact aggregate candidate-set verification/Acceptance, minimum context with complete integrity, and affected existing Workbench actions and presentation. Prove shipped discipline-appropriate defaults, exact applicable instruction/skill selection, governed edits, immutable concurrent/historical binding and exact Order-submitted prompt inspection. Reuse post-UAT installed certification and existing gates; add only missing concurrent-path tests. Compare equivalent representative serial/concurrent elapsed time and context/token use where observable, without new telemetry or weakened correctness. No blanket requirement for schema migration, material dependency propagation, aggregate candidate composition or new UI. Define exact required cases at owning stages.

## Constraints/non-goals

- Keep the existing UAT package separate; no expansion of its T00–T11 implementation scope, historical signed PLAN, protected campaign artifacts or retrospective acceptance claim.
- One coordinator and existing canonical task/Run/Approval semantics extended through their owners, not a new autonomous supervisory-agent system, parallel task representation, second authority store or shadow lifecycle. No distributed worker platform, general-purpose workflow designer or automatic delivery/publishing feature.
- Apply the complete P0–P8 pyramid, FCIS, SoC, DRY, strict typing, canonical ownership, minimum change and architecture fitness. Do not introduce DTO shapes, parallel transport/persistence/domain representations or test-only production success paths.
- A serialized short state/effect admission boundary is compatible with concurrent execution; do not serialize unrelated agent work merely because state updates require coordination.
- No shared mutable agent workspaces; no weakening of verification, protection, exact sign-off, human Acceptance or repository delivery governance.
- Do not adopt the previous UI/current code/test behavior as authority, or prescribe a novel UI dashboard, workflow editor, schema version, scheduler algorithm or storage migration before the owning design resolves necessity.
- No version bump, public release, production change or execution authorization from this intake alone.

## Evidence/references

Resolve current canonical identifiers through the post-UAT `pontivus-order.toml [refs]` before R1/R2/DESIGN/PLAN/R3. The relevant owner inventory to verify includes:

- `GW-DOC-SYSTEM-BRIEF`, `GW-DOC-PRODUCT-IDENTITY`
- `GW-DOC-SYSTEMS-GOVERNANCE-PYRAMID-V1`, `GW-DOC-MINIMUM-CHANGE`, `GW-DOC-PUBLIC-REPOSITORY-DELIVERY`
- `GW-DOC-WORK-ITEM-DOCUMENT-SYSTEM`, `GW-DOC-WORK-LIFECYCLE`, `GW-DOC-LIFECYCLE-CONTEXT`, `GW-DOC-SPECIFICATION-STANDARD`, `GW-DOC-VALIDATION-STANDARD`, `GW-DOC-PROJECT-GOVERNANCE-INTEGRATION`, `GW-DOC-INSTALLATION-READINESS`
- `GW-DOC-EXECUTION-CONTROL-PLANE`, `GW-DOC-TECHNICAL-ARCHITECTURE`, `GW-DOC-OPENCODE-INTEGRATION`, `GW-DOC-TECHNICAL-DECISIONS`, `GW-DOC-CANONICAL-CONTRACTS`
- `GW-DOC-WORKBENCH-UX`, `GW-DOC-WORKBENCH-COMPONENT-ARCHITECTURE`, `GW-DOC-WORKBENCH-THEME`

Historical investigation inputs: [UAT remediation PR #92](https://github.com/pontivus-com/order/pull/92); pre-remediation release commit `7c686470756d35a52ea5f13ffaeaef872f63b231`; original 0.6.0 WorkItem linked above. Exact successor and current source evidence are deliberately not asserted until predecessor closure.
