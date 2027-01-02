<!-- Order template: change-plan-v2; authority: GW-DOC-LIFECYCLE-CONTEXT-V2, GW-DOC-CANONICAL-CONTRACTS-V2, GW-DOC-SPECIFICATION-STANDARD-V2, GW-DOC-LIFECYCLE-CONTEXT-V5, GW-DOC-CANONICAL-CONTRACTS-V4 -->

# Implementation plan — autonomous post-signoff implementation and QA operations

Target `release/v0.6.0` under GW-DOC-PUBLIC-REPOSITORY-DELIVERY. The current change documents the design. Implementing it would add execution and evidence capabilities with minor release impact. This plan grants no execution or test authorization.

## Exact task units/dependencies/objectives

T1 is one cumulative task with no sibling dependencies. Implement the six steps below in order on the same candidate. The task must be independently executable from Approval.baselineCommit under GW-DOC-CANONICAL-CONTRACTS-V4 §7. One writer owns each path.

The [request](work-request.md), [R1 evidence](research.md) and [R2 dispositions](requirements.md) identify the outcome, current gaps and acceptance references for the [design](solution-design.md). The [R3 assessment](readiness-review.md) reviews this package under GW-DOC-SPECIFICATION-STANDARD-V2 §S12. Before execution verify runtime Approval against the exact signed bytes under GW-DOC-CANONICAL-CONTRACTS-V4 §6.

Verify the baseline supports the §37.6 checkpoint path through `src/core/provider-contract.ts`, `src/daemon/execution-turn.ts` and `src/daemon/validation.ts`. The block uses the pre-extension §13 grammar. Verify actual runtime and admission time. If signing under the extended grammar, regenerate the PLAN with complete §40 bindings and repeat readiness. Never assume grandfathering or rely on capabilities produced by this candidate.

## Requirement/design traceability

The numbers below identify ordered steps inside T1. Each row connects the solution design to its implementation and required observation.

| Step | Requirement and design | Change and observable result |
|---|---|---|
| 1 | GW-FR-002-REPRODUCIBLE-AUTHORITY · Authorize and execute | Extend strict manifest, task, event and proof schemas, pure decisions, signed admission, PLAN/R3 guidance and reconstruction. Handle the new events in both exhaustive UI switches before the first checkpoint. Refuse unsafe effects, incomplete bindings and stale material. Reconstruct old approvals unchanged. |
| 2 | GW-FR-003-DURABLE-BOUNDED-EXECUTION · Authorize and execute | Narrow the provider projection and decoder together. Reject unsigned, foreign, wrong-role and multiple terminal requests without changing tool access. |
| 3 | GW-FR-003-DURABLE-BOUNDED-EXECUTION · Authorize and execute | Extend process and copy custody. Compare source and replayed patch hashes and paths, collect bounded verified evidence before disposal, and preserve the original workspace on every outcome. |
| 4 | GW-FR-003-DURABLE-BOUNDED-EXECUTION · Recover by inspecting outstanding work | Wire admission, execution, refusal, restart, prechecks, successor selection and readiness rechecks through existing transactions. Repeated interruptions continue the exact task without duplicate effects, publication or budget charges. |
| 5 | GW-FR-004-INDEPENDENT-VALIDATION · Verify and present | Offer and validate exact evidence at review and settlement. Independent review rejects missing or ineligible evidence. Completion is automatic for valid candidates and for proved V1 no-ops. |
| 6 | GW-FR-005-LOCAL-WORKBENCH · Verify and present | Integrate step 1 event rendering into the execution and review views with evidence and citation attribution. Historical events remain readable without new actions. |

## Module ownership/decomposition constraints and architecture-feedback checkpoints

Apply GW-DOC-TECHNICAL-ARCHITECTURE-V4 and GW-DOC-MINIMUM-CHANGE-V1. Core owns pure decisions, shell owns concrete effects, daemon owns transactions and sequencing, UI consumes admitted facts. No new semantic owner. Permit only §7 minimum same-layer decomposition. Stop for DESIGN/PLAN if a responsibility, contract, dependency direction or authority boundary must change.

The first checkpoint compiles the UI too. When extending RunEventPayload, add explicit OPERATION_REQUESTED and OPERATION_RESULT cases to both `runEventDisposition` and `runEventPresentation` in the same step. Use the existing read-only presentation primitives for the operation id, class and outcome. Keep both `never` checks. Do not add a catch-all or defer variant handling to step 6.

After each of steps 1–5 request the existing `typecheck` checkpoint and inspect the result before proceeding. Keep the schema additions compatible with existing consumers at each boundary. After step 6 check `typecheck` and `build` in separate turns. Inspect compiler-resolved dependencies and effect ownership at each boundary. Repair a failed checkpoint within existing entitlement. Preserve independent V3/V5/V7 proof under GW-DOC-VALIDATION-STANDARD-V1.

## Expected production and test/validation surface

### Codex coordination and file ownership

These assignments guide repository work when delegation is authorized under GW-DOC-AGENT-OPERATING-RULES. They leave T1, its candidate and the provider permissions in GW-DOC-OPENCODE-INTEGRATION-V1 §6 unchanged. A single implementer can follow the same sequence. Use the existing checkout and grant each writer only the listed paths for the active step.

| Step | Writer | Exclusive paths relative to the named directory | Focus for the handoff |
|---|---|---|---|
| 1 | A · contracts and admission | `src/core` contracts.ts, execution.ts · `src/daemon` approval-authority.ts, stage-prompt.ts · `src/shell` sqlite.ts | Point C to the event union and field definitions as soon as they are stable. Identify the signed task and recovery decisions for later consumers. |
| 1 | C · Workbench | `ui/src` run-event-presentation.ts | Handle both new variants in both switches. Confirm exhaustiveness before checkpoint 1. |
| 2 | A · contracts and admission | `src/core` provider-contract.ts | Identify the projection and decoder used to admit one terminal action. |
| 3 | B · shell | `src/shell` process.ts, candidate-workspace.ts | Identify process custody, copy cleanup and verified output boundaries for the coordinator. |
| 4 | Integration coordinator | `src/daemon` coordinator.ts, execution.ts, execution-actions.ts, execution-turn.ts, execution-settlement.ts, validation.ts, runtime.ts, run-control.ts | Integrate A and B. Settle open requests in the existing Cancel transaction. Identify reviewer input and admitted results for D. |
| 5 | D · QA implementation | `src/daemon` candidate-proof.ts, qa-settlement.ts | Trace proof eligibility and settlement to the step 4 inputs. Identify the evidence C must display. |
| 6 | C · Workbench | `ui/src` ExecutionWorkspace.tsx, SignoffReview.tsx | Connect the step 1 presentation functions to the admitted evidence and citations. |

The coordinator pins HEAD, checks scope and existing edits, assigns paths and integrates each step. A and C may overlap in step 1 once the event shape is available. Wait for both before checking the combined diff. Later steps may prepare read-only dependency analysis while waiting for the preceding checkpoint. Route cross-file fixes to the owning writer and recheck the affected boundary. The coordinator consolidates verification results, audits the final diff and alone handles authorized Git delivery.

### Context and independent review

Reuse A across steps 1–2 and C across steps 1 and 6 where available. Give each specialist the baseline, step objective, path grant, applicable authority references, relevant symbols and latest checkpoint outcome. Resolve mandatory authorities directly. Fetch additional source when a dependency warrants it. Avoid repeating whole documents, full logs or conversation history in handoffs.

Return changed paths, affected contracts or symbols, evidence locations, unverified items and blockers. The coordinator passes only relevant changes to the next consumer. Escalate unresolved semantic decisions to their owner and pause the affected work.

After step 6, a read-only reviewer independent of all writers, including D, checks the exact candidate against the acceptance table, resolved dependencies and evidence. Report findings with locations and missing proof to the coordinator. Writers correct their own paths and the reviewer reassesses the resulting candidate. This review confers no runtime approval or test authority.

## Required deletions/replacements

Remove combined provider/interruption counting, gate-membership-only sufficiency and unconditional proof bypasses. Retain the evidence-only no-op branch. Replace any assumption that an operation result proves success with exact event and evidence checks. Preserve existing scheduling and process ownership.

## Completion evidence

The signed typecheck and build gates establish compilation and bundling. The following observations are future candidate validation. Record the candidate identity and evidence for each. Missing or contradictory proof prevents a completion claim.

| Acceptance reference | Evidence producer and required observation | Reject when |
|---|---|---|
| GW-FR-002-REPRODUCIBLE-AUTHORITY | Admission and reconstruction compare signed PLAN and manifest bytes with admitted operations and historical tasks. | A foreign command runs, stale material is accepted or an old task gains authority. |
| GW-FR-003-DURABLE-BOUNDED-EXECUTION | Coordinator history and independent resource inspection establish progress after repeated interruption and the number of actual shared effects. | A mutation repeats, a Cancel resumes, or interruption alone consumes entitlement. |
| GW-FR-004-INDEPENDENT-VALIDATION | Independent reviewer and settlement evidence link each required proof to its exact candidate and demonstrate V1 handling for no-op members. | A refusal, wrong Run or incomplete binding earns credit, or no-op alone forces a hold. |
| GW-FR-005-LOCAL-WORKBENCH | Compare the rendered execution and review views with admitted event identities and evidence. | Attribution differs, historical entries fail to render or the view grants new actions. |
| GW-FR-006-MINIMUM-VERIFIED-CANDIDATE | Independent review compares the candidate diff, resolved dependencies and final gate evidence with the approved scope. | Unnecessary changes, an ownership violation or missing final proof remains. |

## Minimum-change forecast

Twenty-one existing production files. Extend signed data and the existing event union without new tables, dependencies, commands in the project manifest, browser authority or transport surfaces. No test paths or unrelated cleanup. Audit forecast variance against GW-DOC-SPECIFICATION-STANDARD-V2 §§S8–S10.

## Verification contract

Use the implemented candidate for a focused manual comparison in a disposable project under operator control. Select a harmless authorized change with an observable persistent outcome, an independent state check and a known initial value. Record the candidate revision, task, Run and event identities, evidence hashes and independently observed state before and after each interruption. Compare with an uninterrupted execution of the same work from the same initial state. An independent count of actual writes must distinguish a single effect from two writes with identical final state. Inspect the displayed verdict against the event history and compare the final diff with the forecast.

Use existing evidence inspection for rejected inputs and historical records. For a missing observation, record the exact outstanding obligation. If it cannot be exercised manually or through an existing authorized check, obtain separate authority for the specific verification before claiming completion. The checkpoint gates neither launch this assessment nor prove its results. No automated harness or fault injection into production is part of T1.

- Confirm repeated interruption before invocation, after a persistent effect, during candidate publication, during review and before QA commit. Expect one settled request per admission, no duplicate mutation and no repeated completed transition.
- Verify transient access restoration, explicit Cancel, stale authority and actual provider/repair exhaustion take distinct paths. Check concurrent key conflict, unavailable observation and loss of a dirty workspace.
- Check cumulative proof, shared targets, nonzero observations, refused results, foreign Runs, corrupt evidence, no-op and mixed membership, historical reconstruction and UI attribution.
- Inspect scope, dependency direction, absence of new authority and minimum sufficient diff. Use existing format, lint, typecheck and applicable fast smoke checks within GW-DOC-AGENT-OPERATING-RULES. No test changes or campaigns are authorized. A current explicit request naming the exact test and behavior is required for test changes. Report unavailable behavioral proof as unverified.

## Canonical order-tasks block

```order-tasks
{
  "version": 1,
  "tasks": [{
    "id": "T1",
    "objective": "Implement signed operations, recover interrupted work automatically, independently verify completion and present evidence in the six ordered steps of this PLAN.",
    "dependsOn": [],
    "scope": ["src/core/**", "src/shell/**", "src/daemon/**", "ui/src/**"],
    "exclusions": [],
    "acceptanceRefs": ["GW-FR-002-REPRODUCIBLE-AUTHORITY", "GW-FR-003-DURABLE-BOUNDED-EXECUTION", "GW-FR-004-INDEPENDENT-VALIDATION", "GW-FR-005-LOCAL-WORKBENCH", "GW-FR-006-MINIMUM-VERIFIED-CANDIDATE"],
    "changeSurface": [
      "src/core/contracts.ts", "src/core/execution.ts", "src/core/provider-contract.ts",
      "src/shell/sqlite.ts", "src/shell/process.ts", "src/shell/candidate-workspace.ts",
      "src/daemon/approval-authority.ts", "src/daemon/stage-prompt.ts",
      "src/daemon/coordinator.ts", "src/daemon/execution.ts", "src/daemon/execution-actions.ts",
      "src/daemon/execution-turn.ts", "src/daemon/execution-settlement.ts", "src/daemon/validation.ts",
      "src/daemon/runtime.ts", "src/daemon/run-control.ts", "src/daemon/candidate-proof.ts", "src/daemon/qa-settlement.ts",
      "ui/src/run-event-presentation.ts", "ui/src/ExecutionWorkspace.tsx", "ui/src/SignoffReview.tsx"
    ],
    "gateIds": ["typecheck", "build"],
    "authorityRefs": ["GW-DOC-CANONICAL-CONTRACTS-V4", "GW-DOC-TECHNICAL-ARCHITECTURE-V4", "GW-DOC-EXECUTION-CONTROL-PLANE", "GW-DOC-OPENCODE-INTEGRATION-V1", "GW-DOC-VALIDATION-STANDARD-V1", "GW-DOC-WORK-LIFECYCLE-V3", "GW-DOC-WORKBENCH-COMPONENT-ARCHITECTURE-V2", "GW-DOC-SPECIFICATION-STANDARD-V2", "GW-DOC-MINIMUM-CHANGE-V1"],
    "concernIds": ["core", "shell", "daemon", "ui"]
  }]
}
```
