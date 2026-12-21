# Validation standard

**Status:** Binding design standard
**Canonical concern ID:** `GW-DOC-VALIDATION-STANDARD`  
**Versioned concern ID:** `GW-DOC-VALIDATION-STANDARD-V1`  

## 1. Purpose

Validation is not one final test command and does not begin only after implementation.

Pre-execution lifecycle artifacts are continuously validated under [GW-DOC-LIFECYCLE-CONTEXT](lifecycle-context.md). This document defines the execution/candidate validation branches after sign-off.

Order validates the work package and the resulting change at multiple independent boundaries so that a coding agent cannot compensate for a weak specification, a scope breach, or an architecture violation by merely making tests green.

## 2. Validation branches

The execution path contains explicit validation branches.

```text
APPROVED TODO
    |
    v
V0 PACKAGE / APPROVAL VALIDATION
    | fail -> SPEC_INVALID / APPROVAL_STALE
    v
V1 REPOSITORY + GOVERNANCE PREFLIGHT
    | already satisfied -> ALREADY_SATISFIED
    | conflict/drift -> BLOCKED_FOR_REANALYSIS
    v
IMPLEMENT
    |
    v
V2 DIFF / SCOPE VALIDATION
    | breach -> SCOPE_BREACH
    v
V3 MECHANICAL BEHAVIOR VALIDATION
    | fail, repairable -> targeted remediation
    | environment fault -> ENVIRONMENT_BLOCKED
    v
V4 INDEPENDENT SEMANTIC REVIEW
    | fail, repairable -> targeted remediation
    | design/spec defect -> BLOCKED_FOR_REANALYSIS
    v
V5 ARCHITECTURE + GOVERNANCE VALIDATION
    | breach -> GOVERNANCE_BREACH
    v
V6 MINIMUM-CHANGE / ANTI-BLOAT VALIDATION
    | unnecessary surface -> CHANGE_BLOAT
    v
V7 FINAL REQUIRED GATES
    | fail -> classified failure
    v
CANDIDATE_DONE
```

A validation branch is a real signed-execution control-plane transition, not prose in the agent prompt. Pre-signoff phase decisions are owned by `GW-DOC-WORK-LIFECYCLE`; this standard adds no conformance gate to them.

## 3. V0 — Package and approval validation

Prove:

- task derives from an explicit approval;
- approval package hash is current;
- required specification sections are present;
- task dependencies are complete;
- no blocking question has reopened;
- exact execution task is still the signed-off task;
- for source-backed work, the current WorkItem source snapshot still matches the source identity bound into the approved package by `GW-DOC-WORK-ITEM-DOCUMENT-SYSTEM`.

Failure is not repairable by the implementation worker.

## 4. V1 — Repository and governance preflight

Before editing, prove:

- expected repository identity and baseline are present;
- repository rules are readable;
- applicable ADRs/contracts/governance references are readable;
- no governing source changed in a way that invalidates approval;
- the required work is not already satisfied;
- the planned change surface remains plausible;
- the current reconciled WorkItem source has not materially changed since sign-off.

If governance or current implementation materially contradicts the approved package, return to analysis/design. Do not tell the builder to reconcile the contradiction.

## 5. V2 — Diff and scope validation

After implementation, compare actual change surface with the approved task and minimum-change forecast.

Every changed production surface must have one of these justifications:

1. directly required by an approved task;
2. necessary to preserve a binding architecture/governance invariant while implementing that task;
3. deletion of behavior made obsolete or conflicting by the approved task.

Anything else is unauthorized.

A materially expanded surface is a scope breach until the package is re-reviewed and re-approved.

## 6. V3 — Mechanical behavior validation

Run the project-authoritative commands/gates prescribed by the task within its current execution permissions. Order repository agent permission and execution are owned by `GW-DOC-AGENT-OPERATING-RULES`; this standard owns test design and the meaning of validation evidence.

Mechanical validation may include:

- targeted regression tests;
- required existing regression tests;
- type checking;
- compilation/build;
- static analysis;
- schema/contract checks;
- integration checks;
- project structural gates.

Order records exact command identity, environment, exit status, and bounded relevant output.

The implementation agent cannot replace a prescribed gate with another gate it finds easier to pass.

### 6.1 Test design and verification anti-patterns

Verification establishes whether implementation satisfies current functional-pyramid authority. Tests do not prescribe product behavior, implementation topology, internal module boundaries or historical architectural decisions. Verification code follows the same engineering principles as production under `GW-DOC-SYSTEMS-GOVERNANCE-PYRAMID-V1` and `GW-DOC-MINIMUM-CHANGE`.

For Order repository tests authorized under `GW-DOC-AGENT-OPERATING-RULES`:

- Test only public entry points, API/CLI/domain boundaries and hard business invariants; never private/internal helpers, internal call counts or implementation structure.
- Use real code paths and minimal fixtures. Mock only true external boundaries such as network, third-party APIs or clock; never internal modules/services.
- Limit each test function to 25 lines and each test file to 150 lines. Reuse 1–2 tiny helpers where needed. Do not relocate test bodies into scenario modules, fixture frameworks, subprocess protocols or generated code to evade these limits.
- Do not generate boilerplate suites, mock trees or speculative edge-case tests.

The following are prohibited. Where an anti-pattern is a case of `Implementation Topology as Architectural Authority`, `GW-DOC-SYSTEMS-GOVERNANCE-PYRAMID-V1` §18 is the owning provision and applies here without restatement.

| Anti-pattern | Prohibited condition |
|---|---|
| Implementation-coupled verification | Incidental implementation arrangements are treated as verification obligations. |
| Test-driven authority inversion | A historical test overrides current canonical authority. |
| Regression fossilization | Deliberately superseded behavior remains mandatory through a historical test. |
| Test-only production architecture | A production abstraction or compatibility path exists solely to accommodate tests. |
| Duplicated semantic verification | Multiple tests establish equivalent propositions without materially distinct verification value. |
| Shadow domain models | Test infrastructure duplicates canonical schemas, state models or business rules. |
| Test oracle contamination | Expected outcomes are derived from the same decision logic being verified. |
| Excessive internal mocking | Tests primarily validate their own assumptions about private production collaboration. |
| Verification inflation | Test, assertion or coverage counts become independent quality targets. |
| Permanent test quarantine | Invalid or obsolete tests remain disabled indefinitely instead of receiving a disposition. |

These are review principles; no automated source restriction enforces them. They do not remove legitimate verification of current canonical contracts, functional behavior, security and integrity, isolation and permission boundaries, persistence and transaction requirements, external dependency compatibility, supported data migration, required installation and publication artifacts, evidence completeness and authenticity, or user-visible design and interaction requirements. A prescribed structure may be verified only where that structure is itself an explicit current external contract or integrity requirement; a historical internal source arrangement is not such a requirement.

## 7. V4 — Independent semantic review

A fresh read-only reviewer receives:

- approved execution task;
- relevant specification/governance references;
- repository state;
- resulting diff;
- mechanical validation evidence.

It must independently evaluate:

- acceptance criteria;
- scope;
- root-cause alignment;
- downstream invariants;
- hidden fallback/shim behavior;
- missing negative cases;
- unresolved implementation decisions;
- whether tests merely overfit the implemented result;
- whether every changed production module still owns one cohesive architectural responsibility;
- whether an orchestration module has absorbed policy, persistence, effect or transport mechanics;
- whether implementation avoided a required same-layer functional split merely to remain inside the signed file list, or conversely introduced a split that changes semantic ownership/contracts instead of preserving the resolved architecture.

The reviewer returns only:

- `PASS`;
- `FAIL_REPAIRABLE`;
- `BLOCKED_SPEC_OR_DESIGN`.

For a productive current `PASS`, the reviewer also supplies the structured V6 proposition `MINIMUM_SUFFICIENT` or `CHANGE_BLOAT`; the latter includes a non-empty summary identifying removable surface. This is reviewer evidence, not ownership of the durable validation class. The coordinator remains the owner that emits `VALIDATION_PASSED / V6` or `VALIDATION_FAILED / V6 / CHANGE_BLOAT` after V5.

It cannot edit the implementation.

## 8. V5 — Architecture and governance validation

Order must prove that the candidate does not violate the target project's binding rules.

This includes, as applicable:

- ADR constraints;
- dependency direction;
- canonical ownership;
- architecture boundaries;
- strict typing requirements;
- state ownership;
- forbidden compatibility or fallback paths;
- security rules;
- repository-specific execution policy.

Where a project supplies mechanical architecture gates, they are mandatory. V5 runs the exact fitness gates bound by the resolved project manifest to applicable P1 governance rules; merely proving that signed authority files were not mutated is not sufficient V5 evidence.

Where a rule cannot be mechanically proven, independent review must explicitly address it. Module cohesion/decomposition is one such mandatory semantic proposition even when import/effect/type sensors also pass.

Green behavior tests cannot override a governance failure.

## 9. V6 — Minimum-change and anti-bloat validation

Validate the candidate against [GW-DOC-MINIMUM-CHANGE-V1](../governance/minimum-change.md).

The validator asks:

- Is every production change necessary?
- Could an existing owner/capability satisfy the requirement with less new structure?
- Did the implementation add an unnecessary abstraction, carrier, configuration, dependency, state, fallback, or compatibility path?
- Did it perform unrelated cleanup?
- Did it create code for hypothetical future requirements?
- Did it duplicate semantics already owned elsewhere?
- If the diff includes a same-layer physical split, is that split the minimum structure required to preserve an existing responsibility/effect boundary rather than speculative fragmentation? Such an architecture-preserving split is not `CHANGE_BLOAT` merely because it adds a file.
- Did the actual change surface materially exceed the approved forecast?

A failure here is a real validation failure even if all tests pass. V6 consumes the structured minimum-change proposition from the independent V4 reviewer after V5 has passed; it must not manufacture PASS merely because variance evidence was written. `CHANGE_BLOAT` is emitted by the coordinator at V6 and retains the existing one-targeted-reduction policy.

## 10. V7 — Final required gates

After review/remediation, rerun every gate whose evidence may have been invalidated by subsequent edits.

No earlier green result is reused when later edits could affect it.

## 11. Failure classification

Order classifies failures before deciding what may happen next.

| Class | Meaning | Automatic remediation allowed? |
|---|---|---:|
| `TEST_FAILURE` | Candidate behavior fails an approved gate | Yes, bounded |
| `REVIEW_FAILURE` | Reviewer found a local implementation defect | Yes, bounded |
| `SPEC_INVALID` | Approved task/specification is incomplete or inconsistent | No |
| `PRECONDITION_FAILED` | Required repository/runtime precondition is not currently satisfied | No automatic retry; block until explicitly resolved |
| `APPROVAL_STALE` | Approved package no longer matches current authority | No |
| `SCOPE_BREACH` | Implementation exceeded authorized work | No until re-approved |
| `GOVERNANCE_BREACH` | Candidate violates binding architecture/project rule | No blind repair; return to design unless correction is unambiguous within scope |
| `CHANGE_BLOAT` | Candidate contains unnecessary structure/change | One targeted reduction may be allowed if no design decision is required |
| `ENVIRONMENT_BLOCKED` | Required execution environment is unavailable/broken | No semantic retry charge |
| `PROVIDER_FAILURE` | OpenCode/provider session failed operationally | One automatic replacement at most for the exact operational action key; then block, per [GW-DOC-CANONICAL-CONTRACTS §21](../contracts/canonical-contracts.md) |
| `ALREADY_SATISFIED` | Required outcome already exists | No implementation needed |

The model does not choose the failure class where deterministic evidence can decide it.

### 11.1 Autonomous QA settlement and correction

Retain the existing independent V0–V7 sequence. Before R3 readiness and exact sign-off, independently establish sufficient proof for each signed criterion from the task’s gates, independent review and actual baseline/candidate; integrated behavior requiring combined changes belongs to one cumulative task. Resolve human-only criteria as exact pre-signoff authority/evidence. An unverifiable package is not ready. At QA settlement reuse exact current V0–V7 and signed criterion evidence, not a redundant review. An unresolved retained signed finding with exact applicable evidence admits targeted read-only reviewer replay under P6 §38. Only that independent reviewer’s actual classified V4 failure authorizes bounded REMEDIATOR and fresh V0–V7; ordinary review failures are resolved before candidate success. No new defect-discovery phase follows successful independent verification. Existing repair and operational budgets remain cumulative. Missing/corrupt proof is a genuine hold, not an invented V4 failure; material defects beyond signed authority return upstream. P6 §38 owns exact membership, hold/Resume and VERIFIED; independently resolve retained legacy findings or carry them into reanalysis. No routine human acceptance or delivery.

For tasks signed with the extended grammar, executable criterion proof replaces structural gate-ID presence: every signed `acceptanceRef` has a signed `criterionProofs` binding with cumulative AND semantics; each bound gate has `GATE_PASSED` with non-empty immutable evidence on the exact current member's reviewer Run, and each bound operation has an `OPERATION_RESULT` with read-back/hash-verified evidence on the authorized member, producer or QA-linked replay lineage defined by [GW-DOC-CANONICAL-CONTRACTS §40.4](../contracts/canonical-contracts.md). `REVIEW_PASSED` cites each bound proof in `criterionProofCitations`; the reviewer classifies success and the coordinator never infers it from an exit code. Historical tasks without the field retain original §38 gate/reviewer proof requirements. A mixed-round no-op member with signed criteria has no lawful proof path: QA holds with `CANDIDATE_PROOF_UNAVAILABLE` and an exact reason for the existing human reanalysis/Return path, never a silent skip, fabricated proof or invented failure. All-no-op remains terminal at V1 with zero-diff proof and opens no Acceptance. P6 §40 and §38 own the exact carrier, citation, no-op and settlement invariants.

## 12. Evidence law

`CANDIDATE_DONE` requires one current coordinator-owned `VALIDATION_PASSED` result for every V0-V7 stage and one `CANDIDATE_RECORDED` event linking those results to the exact final candidate state as defined by [GW-DOC-CANONICAL-CONTRACTS §§10,17](../contracts/canonical-contracts.md).

A model statement such as "all requirements are met" is never sufficient evidence by itself.
