# Third-party audit prompt — autonomous operations design

Copy everything in the block below to an independent reviewer who has not worked on this design.

---

## Role

You are an independent reviewer. Do not trust any summary, prior review, commit message or claim in this repository. Read the actual files and decide for yourself whether the design is complete and correct. You are reviewing the **design**, not implementing it.

## Subject

The design claims that after human sign-off, the Order daemon can autonomously implement, execute commands, test, perform QA and resolve work without human clicks — and that a daemon shutdown or operational interruption resumes automatically without causing partial effects or waiting for a human.

## Documents to read, in this order

1. `pontivus-order.toml` — `[refs]` and `[concerns.*]`; this resolves every canonical identifier.
2. `docs/governance/systems-governance.md` — `GW-DOC-SYSTEMS-GOVERNANCE-PYRAMID-V1`.
3. `docs/requirements/lifecycle-context.md` and `docs/requirements/work-lifecycle.md`.
4. `docs/order/work-items/work_1420ddbd-81df-4a5a-b0ba-d618c55d567f/solution-design.md`.
5. `docs/order/work-items/work_1420ddbd-81df-4a5a-b0ba-d618c55d567f/implementation-plan.md`.
6. `docs/contracts/canonical-contracts.md` — especially §7, §10, §13, §14, §21, §25, §38 and §40.
7. `docs/architecture/execution-control-plane.md` §14, `docs/architecture/opencode-integration.md` §6, `docs/architecture/technical-architecture.md`, `docs/architecture/workbench.md`.
8. `docs/requirements/validation-standard.md` §11 and `docs/requirements/work-lifecycle.md` §2.4.
9. `git log --oneline -5` and `git show --stat 404ea61d 162f2386` — the two documentation commits.

## Questions you must answer

### A. Authority and canonical ownership
1. Is every new rule owned by its correct canonical layer (P6 for grammar/events/proof, P4 for execution/role/recovery, P3 for QA/workflow consequence)?
2. Is any rule stated twice with conflicting meaning? Are WorkItem documents merely allocating work, or are they improperly acting as authority?
3. Do the P6/P4/P3 documents actually contain the rules, or only references to them?
4. Are all `GW-DOC-*` identifiers in the design and plan resolvable through `pontivus-order.toml [refs]`?

### B. Autonomy — the central claim
5. After sign-off, is there any path where routine implementation, QA settlement or correction waits for a human click? Name the exact file and line if so.
6. Distinguish an operational interruption (crash, restart, failed command, failed gate) from changed authority (signed spec edited, work outside signed scope). Does every operational interruption resume automatically?
7. On daemon restart, how does the coordinator reconstruct where it stopped? Is that reconstruction derived from admitted RunEvents, or from an unproved assumption?
8. Can a half-finished workspace or unsaved edit accidentally become candidate state after a restart?
9. Does a no-op member ever wait for human reanalysis? Should it?

### C. Safety and correctness
10. Is `READ_ONLY` execution genuinely unable to alter the reviewed candidate or live workspace? Where is the disposable copy created and discarded?
11. Is a mutating operation able to double-apply after a crash? What prevents it, and is that prevention mandatory at sign-off?
12. Is `effectKey` applied only where needed, and does it survive a daemon restart?
13. Does the design ever infer success from an exit code alone? Who classifies a result semantically?
14. Is a nonzero exit treated as an observation rather than an automatic failure?
15. Are historical tasks and manifests still valid, with no retroactive capability or rewrite of stored Approval bytes?

### D. Proof and QA
16. Does every signed acceptance criterion have a signed proof binding, and is the binding cumulative rather than substitutable?
17. Are proof events checked for exact event identity, correct Run lineage and immutable hash-verified evidence?
18. Can a reviewer cite a proof from the wrong Run or a no-op BUILDER Run?
19. Is the flat `criterionProofCitations` shape consistent between §10, §40 and the P4/P3 consequences?

### E. Implementation readiness
20. Are the seven tasks T1–T7 each bound to an existing file, correct concern, correct gate and a non-overlapping path?
21. Are there any unresolved decisions left that would force an implementer to invent semantics?
22. Does the plan author test creation without naming exact tests, and does it correctly report proof as unverified until explicitly authorized?
23. Is the design over-engineered relative to the mandate? Identify any rule that adds cost without protecting authority, verifiability or restart safety.

## Output required

Return:

1. **Verdict:** COMPLETE_AND_CORRECT, COMPLETE_WITH_MINOR_DEFECTS, or INCOMPLETE/INCORRECT.
2. **Findings:** each with severity (blocker / major / minor), exact file and line, the question number it answers, and why it is a defect.
3. **Autonomy statement:** one paragraph stating whether the system truly runs unattended after sign-off, including crashes and restarts.
4. **Over-engineering statement:** one paragraph listing anything that should be removed to make the design leaner without losing its promises.
5. **What would make it ready:** the minimum set of changes required for a PASS.

Do not propose new product scope. Do not edit any file. Cite evidence for every finding.
