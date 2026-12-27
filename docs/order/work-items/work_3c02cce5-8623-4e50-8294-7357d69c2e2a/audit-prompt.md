# Audit prompt — readiness repair solution design and implementation closure

Copy this prompt into a fresh-context reviewer session. It is read-only and must not change files, commit, or run whole suites.

```text
Independent read-only audit — Order 0.6.0 R3 repair / Approval closure

Repository: pontivus-com/order, branch release/v0.6.0. Pin the ACTUAL branch HEAD; do not assume the prior 57a627dd baseline remains current. Audit only the published candidate tree/diff after the coordinated documentation commit. Do not edit, commit, push, modify tests, create a checkout, or invent PASS. Avoid whole suites.

Resolve AGENTS.md and pontivus-order.toml [refs]. Read all five WorkItem documents at docs/order/work-items/work_3c02cce5-8623-4e50-8294-7357d69c2e2a/, including the current research/requirements/design/plan; read P0–P8 Functional Pyramid, lifecycle/context, P3 Workbench, P4 workbench/technical architecture, P6 §§6,9–12,17–18,21,25,31,37–40, validation, specification and minimum change. Read the actual source producers and *all* material consumers, not only the listed forecast. Current WorkItem readiness-review.md is an uncompleted review template, not evidence of PASS.

Verify independently, with exact path:line evidence:
1. P3/P4/P6 ownership: only GW-FR-207 qualified DELTA, same-stage normal proposals unchanged; R3 finding-qualified exception does not grant new upstream decisions, phase selection or direct editing.
2. First proposal: typed RETURN_TO_* finding and later explicit human request give the first upstream tuple without circular CREATED dependency. Prompt, schema, parser, admission and applicability are one exact tuple/head.
3. Event grammar: one nonproductive repair HUMAN_INPUT_RECEIVED paired with the same-Run intent; inspect every required-input, interaction, provider-turn, historical feedback and recovery consumer. No provider turn, automatic phase or replayable productive input. Retained historical data unchanged.
4. Publication: one existing WorkItem/path guard, one adoption intent and original postimage writer, no nested locks, redundant Stage Save or second recovery model. Audit C0–C8 including physical writes, lost HTTP response, conflict and old history.
5. Evidence custody: physical original UTF-8 postimage in producing R3 Run evidence directory under deterministic proposal/consent locator, exact SHA/mediaType, immutable write/readback, restart and missing/corrupt refusal. Metadata-only reference is insufficient.
6. Authority: latest applicable owning-stage human receipt, matching repair CONFORMANCE_PASSED by receipt, owner, Run, artifact, postimage/context, physical evidence and material dependency closure; sequential repairs, multiple owners, intervening Return, historical provider events and drift cannot substitute.
7. R3/Approval: repair receipt does not displace human R3 phase-selection epoch; fresh explicit R3 from terminal predecessor. Human Advance without model PASS; accepted R3 document publication in AWAITING_SIGNOFF pending rather than automatically stale; GET nonmutating; exact committed package only signs.
8. P7/P8: one cumulative proposed task with complete scope/changeSurface/concernIds, nine individually targeted r3-rp-* gates in the existing manifest and exactly one criterionProofs binding per six P3 acceptanceRefs. Verify each argv selects one *exact* test identity, with no joined regression or pass-with-no-tests escape. LC-P04 exists; the other eight named tests are prospective, **not present or authorized**, and must fail until actually implemented. Inspect V01–V12 independent public-boundary oracles, existing file-length limits, aggregate bounded execution and explicit test-edit permission. A structurally resolvable signed block is not test coverage or native R3 readiness; do not infer PASS from mechanical gates or unexecuted declarations.
9. Semantic DRY and minimum change: no duplicate rule, store, DTO, framework, shadow spec, alternative writer, UI admission or unrelated change. Inspect actual changed canonical documents and pontivus-order.toml together; old contradictory text must be gone.

Report PASS/FAIL/UNVERIFIED for each with path:line evidence, complete cross-owner omission/duplication findings, actual executed gate evidence (or NOT RUN), manifest/test permission and remaining blockers. Challenge the DESIGN and PLAN against all P0–P8 layers. Do not claim independent approval without an actual independent reviewer or R3 human decision. If any material uncertainty remains: NOT IMPLEMENTATION DESIGN READY with exact defective owner.
```
