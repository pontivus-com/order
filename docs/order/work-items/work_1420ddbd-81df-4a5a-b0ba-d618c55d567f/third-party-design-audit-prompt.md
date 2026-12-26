# Final independent audit — autonomous implementation and QA

Give everything below the divider to a reviewer who did not design, revise or implement this change.

---

## Role

Decide whether the implementation plan is complete, correct, minimal and executable from the actual Order baseline. Start with no presumed verdict. Try to falsify readiness. Ignore prior assurances, including any claim that all findings were closed. If you participated in this change, disclose that and do not claim an independent sign-off.

Work read-only in the existing checkout. Follow AGENTS.md. Do not edit, stage, commit, switch branches, create another checkout, run product operations, create tests or run test campaigns. This review grants no implementation, execution or publication authority.

## Subject

The operator wants the simplest design that lets Order implement signed work, run commands and tests, correct defects, independently perform QA and settle completion without routine human clicks. After random aborts and repeated system restarts, the daemon should inspect durable progress and safely continue outstanding work when it runs again. Distinguish this from an explicit human Cancel. Assess whether implementation can begin without inventing product, recovery, evidence or authority rules.

## Establish the review baseline

Record branch, full HEAD, tree and working-tree status. Use committed bytes from `release/v0.6.0`. The revision under review is `b5fbfa70aecb558c863c9fa5aba3474eda92bc59`. Verify ancestry and examine subsequent relevant changes before choosing the exact review SHA. If the target is missing, divergent or materially superseded, identify the mismatch and withhold a current readiness verdict. Keep local edits separate. Never rely on them to fill a missing baseline capability.

## Documents to read, in this order

1. `pontivus-order.toml` — resolve `[refs]`, concerns and verification gates. Follow the resolved owners if paths have moved.
2. `docs/governance/systems-governance.md` — `GW-DOC-SYSTEMS-GOVERNANCE-PYRAMID-V1`.
3. Resolve GW-DOC-LIFECYCLE-CONTEXT, GW-DOC-WORK-LIFECYCLE, GW-DOC-SPECIFICATION-STANDARD §§S8–S10, GW-DOC-MINIMUM-CHANGE and GW-DOC-WORK-ITEM-DOCUMENT-SYSTEM. Locate the WorkItem's actual requirements, design, PLAN, R3 and Approval evidence where available. State which artifacts are absent and what that prevents you from verifying.
4. `docs/order/work-items/work_1420ddbd-81df-4a5a-b0ba-d618c55d567f/solution-design.md`.
5. `docs/order/work-items/work_1420ddbd-81df-4a5a-b0ba-d618c55d567f/implementation-plan.md`.
6. GW-DOC-CANONICAL-CONTRACTS, especially §§7, 10, 13–14, 17–18, 21, 23, 25, 37.6–37.8, 38 and 40. Compare strict encodings with their prose and transaction rules.
7. GW-DOC-TECHNICAL-ARCHITECTURE, GW-DOC-EXECUTION-CONTROL-PLANE §§12–14, GW-DOC-WORKBENCH-COMPONENT-ARCHITECTURE, GW-DOC-EXTERNAL-FACTS and GW-DOC-OPENCODE-INTEGRATION-V1 §6.
8. GW-DOC-VALIDATION-STANDARD, including §6.1 and §§11–12, and GW-DOC-WORK-LIFECYCLE §§2.2–2.4.
9. Inspect the actual diffs of `404ea61d`, `162f2386` and `b5fbfa70` for lost obligations and stale instructions. Historical plans and codification instructions cannot override current owners.
10. Inspect committed production source at the proposed change boundaries and their consumers. Trace actual symbols and compiler-resolved dependencies where available. Separate capabilities required to execute this PLAN today from capabilities the resulting candidate must deliver. Missing future behavior is a plan defect only if its implementation is unallocated, contradictory or impossible under the signed scope.

## Questions you must answer

### A. Authority and canonical ownership
1. Is every new rule owned by its correct canonical layer (P6 for grammar/events/proof, P4 for execution/role/recovery, P3 for QA/workflow consequence)?
2. Is any rule stated twice with conflicting meaning? Are WorkItem documents merely allocating work, or are they improperly acting as authority?
3. Do the P6/P4/P3 documents actually contain the rules, or only references to them?
4. Are all `GW-DOC-*` identifiers in the design and plan resolvable through `pontivus-order.toml [refs]`?

### B. Autonomy — the central claim
5. After sign-off, is there any path where routine implementation, QA settlement or correction waits for a human click? Name the exact file and line if so.
6. Distinguish repeated involuntary drive loss, provider failure, timeout, command observation, failed gate, temporary prerequisite loss, actual blocker, explicit Cancel and changed authority. Which consume budgets, resume automatically or require a human? Can a transient wait lose its wake-up or repeat forever after restoration?
7. On daemon restart, how does the coordinator reconstruct where it stopped? Is that reconstruction derived from admitted RunEvents, or from an unproved assumption?
8. Can a half-finished workspace or unsaved edit accidentally become candidate state after a restart?
9. Can a no-op bypass outstanding work, including a shared mutation, or force unnecessary human reanalysis? Check mixed and all-no-op membership.

### C. Safety and correctness
10. What does the disposable copy isolate, and what still depends on trusted commands? Check live edits, candidate replay, path escapes, process drainage, output capture, inherited secrets and cleanup on interruption.
11. Is a mutating operation able to double-apply after a crash? What prevents it, and is that prevention mandatory at sign-off?
12. Trace key acquisition, conflict, check, effect, result, retirement and release across Runs. Can another writer invalidate a check? What happens on partial state, inconclusive evidence or a lost result? Can every admitted request settle exactly once without asserting an unknown outcome?
13. Does the design ever infer success from an exit code alone? Who classifies a result semantically?
14. Is a nonzero exit treated as an observation rather than an automatic failure?
15. Are historical tasks and manifests still valid, with no retroactive capability or rewrite of stored Approval bytes?

### D. Proof and QA
16. For new extended tasks, does every criterion have resolvable cumulative proof? Can the implementation task itself be admitted under the actual baseline grammar? Verify the transition by admission time and signed bytes. Do not assume historical status from the WorkItem name.
17. Are proof events checked for exact event identity, correct Run lineage and immutable hash-verified evidence?
18. Try citing an abandoned producer, sibling Run, no-op builder, checkpoint, refusal, interrupted request, precheck, future gate or stale observation. Can independent review still prove a recovered effect without repeating it?
19. Is the flat `criterionProofCitations` shape consistent between §10, §40 and the P4/P3 consequences?

### E. Implementation readiness
20. Parse the actual order-tasks block against the current strict schema. Verify the single T1, six ordered steps, forecast paths, scopes, exclusions, concerns, gate coverage, dependencies and reference closure. Recompute counts. Trace each step to its source owner and consumers. Look for omitted paths, stale allocations and a requirement for sibling candidate bytes.
21. Can each intermediate typecheck and build checkpoint succeed in order? Inspect exhaustive event consumers, schema changes, provider projection, cancellation transactions and QA settlement. Verify the current coordinator can execute the checkpoint sequence without candidate-only capabilities. Identify the first impossible step or unresolved decision.
22. Map each acceptance reference to observable evidence, its producer and the rejection condition. Can the available gates actually prove the behavior? Separate existing checks, future proof and missing test authorization under AGENTS.md. A passing schema or typecheck alone cannot certify recovery.
23. For each added mechanism, identify the concrete failure it prevents. What can be removed or reused while preserving autonomy, evidence integrity and safe restart? Do not propose a new subsystem without demonstrating necessity.

## Required interruption walkthroughs

Reason from the pinned documents and source. These are paper traces. For each case show the last committed fact, possible live effect, next eligible action, proof needed, budget impact and expected human involvement. Identify the first uncertain transition if a trace cannot be completed.

- Two consecutive daemon losses on the same action, then a restart during replacement preparation.
- Abort with dirty edits, after patch persistence before publication, and after publication before review.
- Loss immediately before and after a shared effect, including an unavailable observer, another request for the same key and a later successful check.
- Cancel racing with an in-flight command and a restart during physical drainage.
- Loss during independent review, after a committed verdict and before aggregate QA settlement.
- Temporary resource loss and restoration compared with corrupt evidence, exhausted repair and changed signed authority.

## Output required

Return:

1. Give the review SHA and one plan verdict — COMPLETE_AND_CORRECT, COMPLETE_WITH_MINOR_DEFECTS, INCOMPLETE/INCORRECT or INSUFFICIENT_EVIDENCE. State separately whether the design is implementable, whether this exact package is eligible for sign-off and which runtime behavior remains unverified.
2. Lead with findings in severity order. For each give the question number, exact file and line range, governing owner, concrete failure sequence, impact and smallest necessary correction. Cite both sides of contradictions. Use blocker for unsafe or impossible execution, major for missing required behavior or semantics, and minor only for defects that cannot change implementation.
3. Account for all 23 questions with PASS, FAIL or UNVERIFIED and evidence. Include the six-step traceability table and interruption walkthroughs. Identify commands actually used and any access or verification limits.
4. Summarize autonomy and remaining human decisions in one paragraph. Give a separate minimum-change assessment identifying what can be deleted or why nothing further should be removed.
5. Give a final GO or NO-GO for starting implementation and list only outstanding prerequisites. A blocker, major defect or unverified prerequisite precludes GO. Distinguish future runtime validation from an execution prerequisite. Never imply that a favorable review grants sign-off.

Do not change the repository, expand scope or repair the plan during review. If no material findings remain, state that explicitly and cite the evidence that closed the highest-risk cases.
