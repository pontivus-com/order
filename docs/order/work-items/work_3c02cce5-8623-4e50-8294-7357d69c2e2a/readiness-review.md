<!-- Order template: delivery-r3-v2; authority: GW-DOC-LIFECYCLE-CONTEXT-V2, GW-DOC-SPECIFICATION-STANDARD-V2, GW-FR-098-READINESS-AUTHORITY-TOPOLOGY-REVIEW -->

## Readiness verdict

**GITHUB P7-01–P7-04 SOURCE PACKAGE PREPARED; human implementation sign-off NOT GRANTED.** The `APPROVAL-SIMPLIFICATION` test-first record contains 25 exact cases (14 passing and 11 correctly failing before the production repair), with a single complete unsigned §13/§40 task candidate in PLAN §6.5. The GitHub branch, pinned PR merge-candidate verification, committed material paths, manifest refs and task-binding identities have been statically checked. GitHub evidence does not establish an Order runtime's immutable R3 ArtifactRef/conformance package, native V3 proof or the required independent human decision. Historical R3-repair sign-off is not authority for this new task.

This repository draft covers Order defect `work_3c02cce5-8623-4e50-8294-7357d69c2e2a` on `release/v0.6.0`, implementation baseline `89ef1ceab6ab246714aeb768c9a6b06d9fc52ec7` and the follow-up changes identified below. The operator authorized implementation outside native sign-off. No deployment or Pontivus AWB UAT was performed. Native R3 and Approval decisions remain unverified.

## Authority topology review

The [work request](work-request.md) retains the P2 outcome. The [R2 ledger](requirements.md) identifies GW-FR-207 and GW-FR-212 as the existing deltas and traces additional unchanged Git, source, history and observation requirements. [DESIGN §7](solution-design.md) applies GW-DOC-TECHNICAL-ARCHITECTURE to existing core, shell, daemon and browser owners. No new P5 decision is proposed. Check the actual dependency direction and uniqueness of each decision against GW-DOC-SYSTEMS-GOVERNANCE-PYRAMID-V1 and GW-DOC-MINIMUM-CHANGE. In particular, verify P6 §§11, 18, 32 and 34.5 together across publication, Return, Git and HTTP errors.

## P1-P7 traceability review

The historical [plan](implementation-plan.md) assigned the original repair outcomes to `R3-REPAIR-CLOSURE`; its six criterion bindings resolved to nine individual selectors in `pontivus-order.toml`. That proof is **not** the new §6 Approval task. The following crosswalk is retained as the original repair's evidence only; GW-FR-212 B10–B12, DESIGN §7 A01–A14 and PLAN §6 require their own independent readiness review.

| R2 acceptance | Design and PLAN | Evidence to inspect in PLAN §3 |
|---|---|---|
| B01–B02 | S0–S3, I1–I2 | V01–V03 and V06 cover finding identity, supersession, input preservation and separate consent. |
| B03–B04 | S4–S6, I3 | V04–V06 and V12 cover physical bytes, exact persisted dependencies, interruption and retry. |
| B05–B06 | S2 and S7, I4 | V02 and V07–V08 cover prior proposals, repeated repair, fresh review and human Return. |
| B07–B08 | S8, I5 | V09–V10 and V12 cover pending publication, material drift, sign-off and signed task continuity. |
| B09 | I5 | V11 checks a classified failed review and the retry action in Readiness. |

## Lifecycle package completeness

The six `defect-v2` files occupy the expected paths under GW-DOC-WORK-ITEM-DOCUMENT-SYSTEM §9. The audit prompt has no lifecycle role. Repository presence establishes neither current ArtifactRefs nor a signed package. The edited drafts require fresh comparison with the exact material reviewed by the human.

## P7 verification — Approval simplification

**P7 test-first preparation COMPLETE; native implementation sign-off NOT READY.** The exact release-branch test-first package contains **25 independent cases across six authorized files**, with **14 PASS and 11 legitimate pre-refactor contract RED**, no test >25 lines, no file >150 lines, no more than two small helpers and no internal mocks or new fixture framework. Each literal name has a registered bounded `verification.approval-*` selector and its own exact `materialRefs`. A red case proves required behavior not yet implemented; neither GitHub CI success nor the number of registered cases signs P7.

| Existing coverage area | Proven case identity and results | Required behavior preserved for P7/implementation |
|---|---|---|
| B10–B11 / A01–A03, R12/AP1–AP3 | `approval-publication-read` RED; `approval-publication-conflict` RED; `approval-publication-staging` RED; `approval-publication-recovery` PASS; `approval-publication-unknown` PASS | Typed pending versus positively incompatible original R3 custody, missing new-file target, unknown physical inspection, no effects on either GET, exactly one original publication on recovery. Ordinary `LC-R03` already exercises BEFORE_INTENT/INTENT_POSTIMAGE/ADOPTED recovery; no parallel writer/staging suite. |
| B10–B11 / A04–A06, R15–R16/AP3–AP4 | `approval-git-toolbar`, `approval-git-settlement`, `approval-git-postcondition`, `approval-git-deletion`, `approval-git-readback`, `approval-git-identity`: **all PASS** | Exact reviewed Git consent/path-only commit; stale HEAD; real hook-changed committed bytes and unavailable committed-object readback (retain advanced HEAD on refusal); tracked archive-marker deletion and missing direct-local Git identity. Preserve active-Run and Git-operation blockers. |
| B10 / A07–A08, R13–R15/AP2–AP3 | `approval-prerequisites` PASS; `approval-prereq-documentation`, `approval-prereq-integrity`, `approval-prereq-invalid`, `approval-prereq-baseline`: **4 RED** | All **five P6 §34.5 codes** have distinct literal oracles across prerequisite/publication cases; true persisted two-edge R3↔PLAN cycle is incorrectly admitted (200 vs safe 500); malformed criterion-proof task reaches R3 and yields generic rather than `SIGNOFF_PACKAGE_INVALID`; missing committed non-WorkItem verification material yields generic rather than `SIGNOFF_BASELINE_CONFLICT`. Source UPDATED correctly keeps ordinary 409. Existing `LC-W04/W05/W06`, `R3-RP-APPROVAL` preserve earlier source/Save/stale/mutation refusal. |
| B10–B11 / A09–A10, R17/AP5 | `approval-package-membership` RED; `approval-current-review` RED; `approval-controlling-proof` PASS; `approval-review-supersession` PASS | Unique ID-sorted current closure, unrelated history must not veto current sign-off, actual missing current closure refuses, superseded retained hash cannot sign new package. Historical Run/QA results may be inspected, not used as current authorization. |
| B11 / A11, R18/AP6 | `approval-return` PASS, with existing `LC-S02`, `LC-P06/P07` strict reach/refusal proof | Exact human Return remains available under unrelated package GET failure with reason, reached destination and persisted receipt; no duplicate general refusal test. |
| B11 / A12–A13, R19/AP7 | `approval-signoff-result`, `approval-signed-history` PASS; `approval-signoff-ambiguous`, `approval-unsigned-history` RED | Unique immutable Approval/task despite lost response; signed BLOCKED EXECUTION → human Return → PLAN; unknown result/readback must retain approver and avoid false settlement; after prior signed human Return to R3/ACTIVE, **current browser Readiness Start is absent** because predecessor observation is stale, blocking a later unsigned episode before its historical selection can be exercised. |
| B12 / A14, AWB installation UAT | Not part of synthetic test-first P7 gates | Requires original installation HTTP/Run/source/Git facts and actual corrected operator behavior. |

**Individual exact-case outcomes** (GitHub Actions; not native signed V3):

| Gate | Pre-refactor result | Independent observable oracle |
|---|---|---|
| `approval-publication-read` | RED | Both pending GETs generic 409; Run/decision/file unchanged. |
| `approval-publication-recovery` | PASS | One R3 disposition; repeat recovery no duplicate. |
| `approval-publication-conflict` | RED | Incompatible R3 target generic instead of typed conflict. |
| `approval-publication-staging` | RED | Accepted R3 absent target gives generic instead of pending code; no GET effects. |
| `approval-publication-unknown` | PASS | Real unreadable target not mislabeled pending/conflict; no GET effects. |
| `approval-git-toolbar` | PASS | Reviewed browser WorkItem-only commit leaves unrelated staged file. |
| `approval-git-settlement` | PASS | Stale HEAD rejected, re-reviewed HEAD allowed. |
| `approval-git-postcondition` | PASS | Real hook alters committed bytes; refusal retains advanced HEAD. |
| `approval-git-deletion` | PASS | Tracked archive-marker deletion uses null reviewed hash and commits exact path. |
| `approval-git-readback` | PASS | Real post-commit hook removes committed Git object; settlement refuses. |
| `approval-git-identity` | PASS | Missing repository-local user.name blocks commit before HEAD effect. |
| `approval-prerequisites` | PASS | Valid source UPDATED, ordinary 409 and no Approval. |
| `approval-prereq-documentation` | RED | WorkItem-only uncommitted required Markdown generic instead of `DOCUMENTATION_COMMIT_REQUIRED`. |
| `approval-prereq-integrity` | RED | Persisted impossible two-edge dependency cycle returns HTTP 200 instead of 500. |
| `approval-prereq-invalid` | RED | R3 accepted invalid PLAN criterion-proof binding, wrong code. |
| `approval-prereq-baseline` | RED | Missing committed required verification file, wrong baseline code. |
| `approval-package-membership` | RED | Prospective closure lacks canonical ID ordering. |
| `approval-current-review` | RED | Unrelated Approval-history failure vetoes valid current Review. |
| `approval-controlling-proof` | PASS | Losing current package closure disables sign-off. |
| `approval-review-supersession` | PASS | Old hash selection cannot authorize replacement. |
| `approval-return` | PASS | Human Return under package GET failure reaches R3 with exact receipt. |
| `approval-signoff-result` | PASS | One Approval/task after lost HTTP reply, no replay. |
| `approval-signed-history` | PASS | Explicit human Return from BLOCKED EXECUTION preserves signed history. |
| `approval-signoff-ambiguous` | RED | Lost response/readback loses Review and submitted approver presentation. |
| `approval-unsigned-history` | RED | After lawful signed Return to R3, browser cannot offer current Readiness Start; subsequent unsigned assertions are downstream. |

**Traceable runs:** [initial exact cases](https://github.com/pontivus-com/order/actions/runs/52248583090); [publication/conflict, Git hook, current Review](https://github.com/pontivus-com/order/actions/runs/52255964496); [Return corrected](https://github.com/pontivus-com/order/actions/runs/52256614297); [R3 staging, human-invalid PLAN](https://github.com/pontivus-com/order/actions/runs/52261383518); [tracked deletion](https://github.com/pontivus-com/order/actions/runs/52261951245); [unavailable physical inspection and non-WorkItem baseline](https://github.com/pontivus-com/order/actions/runs/52262505003); [signed-to-unsigned browser Start](https://github.com/pontivus-com/order/actions/runs/52263102565); [persisted cyclic integrity](https://github.com/pontivus-com/order/actions/runs/52263353528); [direct-local Git identity](https://github.com/pontivus-com/order/actions/runs/52263992324). Earlier invalid fixture attempts are **not** classified as product RED; their corrected real predicates are the retained cases. Every case was selected individually, without a suite-wide campaign.

**GitHub-only readiness closure:** **P7-01 verified** — campaign branch `release/v0.6.0`, source audit baseline `0fa2e95d`, and [PR 96 merge-candidate CI run 52264685651](https://github.com/pontivus-com/order/actions/runs/52264685651) with successful pinned checkout identity. **P7-02 verified for GitHub** — locked dependencies, exact toolchain, format, lint, typecheck, build and package checks pass; 25 individually executed case identities retain 14 PASS/11 required pre-refactor RED. **P7-03 statically verified, with required AP6 scope correction** — 16 existing production paths, including `src/daemon/stage-currentness.ts` as the sole currentness/Run epoch observer, eight exact acceptance refs, 16 authority refs, five concerns, 37 proposed gate IDs and their material refs resolve through the committed repository manifest. The browser signed-to-unsigned regression independently proves that the old epoch-blind daemon predecessor is a necessary correction under DESIGN §7.6; it is included in the unsigned PLAN task before native sign-off. This proves repository *source membership*, **not** a runtime R3/PLAN conformance or human selection. **P7-04 prepared** — one fully populated **unsigned** `APPROVAL-SIMPLIFICATION` task JSON in PLAN §6.5, with eight explicit nonempty `criterionProofs` bindings and no extra operations. GitHub does not issue an Order `GATE_PASSED` citation or an R3/Approval signature. After this documentation commit, the updated current GitHub HEAD must be selected for independent review; no local checkout is part of this verification task.

**Disposition:** The GitHub-only P7-01/P7-04 source/CI package remains prepared, with the single task **unsigned** and no verified native human R3 decision. Subsequent candidate `39e34977` contains actual B1–B3 production changes: all **25 Approval exact gates pass**, but the **B4 independent acceptance is BLOCKED** because historical R3 preservation passes only 1/9, even on isolated retry, and `src/daemon/stage-currentness.ts` lies outside the 15-path task forecast. The unchanged AP6 Return guards in core/ActivityWorkspace also require exact DESIGN §7 reconciliation; see PLAN §6.2. Passing new cases does not waive historical failures, unapproved scope or independent V4–V7. Implementation must not be reported complete. B12/A14 installation UAT remains open. No local machine or additional test framework is part of this GitHub-only disposition.


## Evidence

Follow-up changes within PLAN §5 concern `src/daemon/approval-authority.ts`, `tests/stage-publication-recovery.test.ts` and `tests/workflow-r3-signoff-return.test.ts`. Browser fixtures used `ORDER_TEST_CHROMIUM` for installed Chromium build 1259 including the headless shell and a temporary distribution catalog verified at `89ef1cea`. The local runs differ from the native manifest environment. The fixture's `uat-task` and candidate review belong to an isolated project. They confer no execution, verification or acceptance status on this WorkItem.

Each PLAN §3 selector ran separately and returned exit code 0 with one passing case on its successful invocation. Bun reported the following durations in seconds.

| Input | Proposal | Consent | Settlement | Recovery | Review | Approval | Readiness UI | Approval UI |
|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 5.80 | 19.10 | 17.07 | 19.44 | 21.48 | 30.17 | 27.51 | 29.96 | 20.73 |

The first Proposal invocation exceeded its deadline and exited 124 at 20.08 seconds despite passing assertions. The retry and Readiness UI finished close to their respective 20- and 30-second limits. These observations leave little timing margin and establish no native gate result.

## Adversarial findings

1. The baseline Approval case stopped at signed task creation. Extending it through completion exposed a 35-second timeout. The PLAN still referenced the previous DESIGN. The scheduler deferred execution when that historical identity conflicted with the current R3 selection. Giving live artifacts precedence in `currentApprovalMaterialSet` allowed the run to finish in 27.92 seconds. Independent review identified a risk that the signed manifest could mask changed live material and confirmed the corrected precedence after removal of that override. In the final Approval run, the same signed fixture task reached `CANDIDATE_DONE`, candidate review recorded `VERIFIED` and the fixture WorkItem reached `COMPLETE`.
2. The original recovery case reused its runtime. `R3-RP-RECOVERY` now closes and reopens the database and reconstructs the coordinator before checking reuse of the original evidence and exactly one receipt. This exercises durable recovery within one test process.

| planTaskId pair | shared mutation/contract/effect or verification coupling | safe-overlap evidence |
|---|---|---|
| No pair | Consent, publication and receipt share one effect chain. | I1–I7 are internal steps. No concurrent execution tasks are proposed. |

| planTaskId dependency | real prerequisite | no candidate-byte transfer? |
|---|---|---|
| `R3-REPAIR-CLOSURE` has no predecessor | No inter-task prerequisite | Yes, one candidate contains the complete change. |

## Exact defective layer/return stage when not ready

The historical freshness discrepancy concerned P8. For the prospective correction, review R2 coverage, DESIGN §7 ownership and PLAN §6 scope and proof before native admission. An unresolved requirement belongs to R2, a competing semantic owner to DESIGN and an incomplete task or verification binding to PLAN. Implementation and installation evidence remain outstanding. The human selects any Return under GW-DOC-WORK-LIFECYCLE.
