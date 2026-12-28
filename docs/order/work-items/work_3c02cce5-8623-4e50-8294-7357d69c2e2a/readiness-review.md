<!-- Order template: delivery-r3-v2; authority: GW-DOC-LIFECYCLE-CONTEXT-V2, GW-DOC-SPECIFICATION-STANDARD-V2, GW-FR-098-READINESS-AUTHORITY-TOPOLOGY-REVIEW -->

## Readiness verdict

**NOT READY for native implementation sign-off.** The current `APPROVAL-SIMPLIFICATION` P7 review incorporates all eleven individual test-first cases executed against `release/v0.6.0` through 2026-12-28. Six pass; four reproduce required but unimplemented Approval contract behavior, and Return remains an unqualified timeout. The last test-first correction commits do not implement AP1–AP8 or establish native V3 gate availability, current R3 closure/criterion sufficiency or a human authorization. Historical R3-repair sign-off and regression evidence below is not authority for this new task.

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

**Test-first execution reassessed; native P7 sign-off NOT READY.** Six previously authorized test files now contain **17 individually registered and size-compliant cases**, with **10 PASS and 7 legitimate contract RED** against unchanged production code. The earlier Return and Git-toolbar fixture problems are corrected and GREEN. Three extra proposed tests whose inputs were invalid (manifest mutation classified correctly as `STALE_AUTHORITY`, malformed PLAN never reached R3, signed-then-unsigned test failed under competing Run-start custody) have been withdrawn along with their selectors. Their failure does not prove product defects. GitHub Actions evidence is not native V3 proof or signed criterion evidence.

| Acceptance / owner | Current registered or existing evidence | Unverified exact behavior required before criterion-proof sufficiency |
|---|---|---|
| B10–B11 / A01–A03; R12, AP1/AP3 | `approval-publication-read` RED: both read-only GETs return wrong generic code while retaining Run/decision/file state. `approval-publication-conflict` RED: real incompatible target returns generic code. `approval-publication-recovery` PASS: one original disposition across restart. | First-intent/new-file, owned prefix/complete staging, unavailable inspection and physical durability remain distinct R3-specific custody proofs; `LC-R03` covers the ordinary writer, not all R3 GET classes. No false new intent, duplicate publication or recovery from a GET. |
| B10–B11 / A04–A06; R15–R16, AP3/AP4 | `approval-git-toolbar` and `approval-git-settlement` PASS; `approval-git-postcondition` PASS with real hook mutation, retained new HEAD and refused altered committed bytes. `approval-prereq-documentation` RED with wrong prerequisite code. | Tracked deletion and unknown postcommit readback remain conditional on distinct public proof; no need for another successful toolbar/stale-HEAD/hook test. Source/material baseline precedence still requires separate real predicates. |
| B10 / A07–A08; R13–R15, AP2/AP3 | `approval-prerequisites` PASS on real UPDATED source; `approval-prereq-documentation` RED; `approval-prereq-integrity` RED after persisted cyclic dependency graph yielded HTTP 200 rather than safe `INTERNAL_ERROR`/500. Existing `R3-RP-APPROVAL` preserves earlier source/drift refusal. | `SIGNOFF_BASELINE_CONFLICT` and `SIGNOFF_PACKAGE_INVALID` remain without qualified producing predicates; prior manifest/PLAN fixtures were invalid and removed. Independent known-missing-vs-I/O, Save diagnostic and current upstream stale precedence evidence must not be replaced by generic 409 checks. |
| B10–B11 / A09–A10; R17, AP5 | `approval-package-membership` and `approval-current-review` RED; `approval-controlling-proof` PASS on independently lost current closure; `approval-review-supersession` PASS on old browser selection after new HEAD/hash. | Unrelated Run/QA failures, dirty relevant authoring and same-key placeholder admission remain conditional where their distinct predicate is not already proved. Current Review does not infer authorization from historical evidence. |
| B11 / A11; R18, AP6 | `approval-return` **PASS**: Return remains available after unrelated package GET failure when target selection is valid; real receipt and reached R3 are preserved. `LC-S02`, `LC-P06`, `LC-P07` retain wrong-owner/reach/stale-sequence refusal. | True unsettled Save/adoption/mutation custody and controlling predecessor history require their existing domain preservation assertions; a duplicate general Return-refusal suite is prohibited. |
| B11 / A12–A13; R19, AP7 | `approval-signoff-result` and `approval-signed-history` PASS. `approval-signoff-ambiguous` RED: server persisted unique Approval but browser left Review during simultaneous response/readback loss and lost visible approver. Historical `R3-RP-APPROVAL` proves repeat refusal and some late drift. | A genuinely later unsigned AWAITING_SIGNOFF after prior signed episode is unqualified. `AP-SIM-UNSIGNED-HISTORY` was withdrawn because setup twice failed to establish a second current R3 Run without competing mutation custody; no qualified expectation was reached. |
| B12 / A14; separate installation UAT | Historical AWB decision/Run sequence exists, but no attributed Approval error/material custody snapshot. | Actual AWB HTTP/Run/source/HEAD/Git failure and observed correction; not a pre-signing synthetic gate or historical fixture substitute. |

**Verified P7 structure (static gate audit, current branch).** The prospective one-task `APPROVAL-SIMPLIFICATION` design retains AP1–AP8, the fifteen unchanged forecast production paths, eight resolved acceptanceRefs and five effective concerns (`core`, `shell`, `daemon`, `ui`, `verification`). The manifest now registers **17 exact Approval selectors** (10 PASS / 7 RED in external baseline) with test-file/helper/lock material references and bounded per-case timeouts. Three invalid proposed cases were deleted, not quarantined; existing historical `r3-rp-*` and required `dependency-lock`, `typecheck`, `build` remain unchanged. Correct material identity enters PLAN/R3 through `src/daemon/authority.ts:969–982`, requiring renewed current review. There is no executable `order-tasks` block, current native V3 proof, complete §40 criterion sufficiency or human sign-off.

**GitHub Actions evidence (2026-12-28).** The original [corrected eleven-case baseline](https://github.com/pontivus-com/order/actions/runs/52248583090) established six PASS/four product RED/one unqualified Return. [Additional exact cases](https://github.com/pontivus-com/order/actions/runs/52255964496) proved the new Git hook and two Review refusal cases while detecting invalid manifest/PLAN fixtures; [focused Return](https://github.com/pontivus-com/order/actions/runs/52256614297) passed after target selection was corrected, and ambiguous sign-off remained RED. A later [exact unsigned-history attempt](https://github.com/pontivus-com/order/actions/runs/52258012224) failed with `WORKITEM_MUTATION_IN_PROGRESS` before new R3 admission; that test and gate were removed as unqualified, not retained as product RED. The final retained case set comprises 17 case identities. These GitHub runs are real evidence of pre-refactoring behavior but do not qualify the stale connected Vagrant checkout or native signed V3.

The qualified current **17-case** disposition (external GitHub Actions evidence, not native signed V3) is:

| Gate | Outcome | Specific independent evidence |
|---|---|---|
| `approval-prerequisites` | PASS | Valid changed WorkItem source, ordinary 409 and no Approval. |
| `approval-prereq-documentation` | RED | WorkItem-only uncommitted documents incorrectly use generic 409 rather than `DOCUMENTATION_COMMIT_REQUIRED`. |
| `approval-prereq-integrity` | RED | Persisted cyclic ArtifactRef dependency graph incorrectly admitted with HTTP 200, not safe internal 500. |
| `approval-publication-read` | RED | Both GETs return generic conflict instead of `READINESS_PUBLICATION_PENDING` without GET effects. |
| `approval-publication-recovery` | PASS | Exactly one adopted disposition after restart; no duplicate. |
| `approval-publication-conflict` | RED | Incompatible original target incorrectly classified `CURRENT_STATE_CONFLICT` instead of `READINESS_PUBLICATION_CONFLICT`. |
| `approval-git-toolbar` | PASS | Current eligible status, real review/consent and path-only commit leave unrelated staging alone. |
| `approval-git-settlement` | PASS | Stale HEAD refused, re-reviewed HEAD allowed. |
| `approval-git-postcondition` | PASS | Real Git hook changed committed bytes; postcondition rejected while retaining published commit. |
| `approval-package-membership` | RED | Current closure not returned in canonical ID order. |
| `approval-current-review` | RED | Unrelated Approval-history query error falsely vetoes current sign-off. |
| `approval-controlling-proof` | PASS | Loss of current package closure independently disables sign-off. |
| `approval-review-supersession` | PASS | Retained old hash does not authorize replacement after new HEAD. |
| `approval-return` | PASS | Return under unrelated package outage persists exact human decision and R3 destination. |
| `approval-signoff-result` | PASS | Lost response persists one Approval and task without replay. |
| `approval-signed-history` | PASS | BLOCKED EXECUTION then explicit human Return to PLAN preserves old signed history. |
| `approval-signoff-ambiguous` | RED | During response and required readback loss, browser leaves Review and loses submitted approver. |

**Independent test-first completeness verdict: PARTIALLY COMPLETE / NOT P7-QUALIFIED.** The six authorized files now contain **17 literal, size-compliant cases** with valid manifest selectors/material refs. Exact external runs support **10 PASS and 7 genuine RED** against unchanged AP1–AP7 production bytes. The Return browser oracle, real Git hook, controlling-proof loss and superseded selection are qualified; no duplicate generic Return suite was created. The attempted mixed-baseline and author-invalid fixtures correctly failed earlier authority stages, and the later-unsigned fixture never established new R3 ownership; those three tests/gates are withdrawn. **Remaining distinct proof**: admissible R3 first-intent/partial-staging/unknown inspection; genuine `SIGNOFF_BASELINE_CONFLICT` and `SIGNOFF_PACKAGE_INVALID`; postcommit observation unavailable/tracked deletion if not otherwise established; select source/Save/integrity fault precedence; later signed-then-unsigned historical selection. `AP-SIM-PUBLICATION-STAGING` is not registered without a safely controlled public boundary. No current native V3 execution, eight-criterion §40 proof sufficiency, current R3 material closure or human sign-off exists. P7 remains unsigned.

**Exact outstanding admission sequence.**

1. The six originally authorized test files now retain **17 individually registered cases**, 10 external PASS and 7 intentionally RED. The Return, hook, controlling-proof and supersession cases are qualified; invalid mixed-baseline, pre-R3 malformed-PLAN and two failed unsigned-history fixtures are explicitly rejected, not quarantined. All current tests satisfy the ≤25 lines/test and ≤150 lines/file limits and no new fixture framework was created. Keep current red contracts red until AP1–AP7; do not add a case merely to increase count.
2. Only the **remaining distinct acceptance predicates** above need new verification design: original accepted R3 staging/unknown observation, true baseline conflict and human-invalid reviewed inputs, unavailable Git postread, unresolved Save/authority classification and later unsigned selection. A new test requires a genuinely admitted external state, independent literal P6 oracle, no internal service mock, bounded test size and exact individually registered gate/material refs. The connected Vagrant `order/` checkout was observed stale at `78c18ca0` while the GitHub branch advanced; synchronize the existing authorized checkout (no clone/worktree) and verify native Chromium, `dist/`, exact OpenCode version and signed serial V3 gates before treating GitHub results as native certification.
3. Only after every selected test is independently adequate and executable, reconcile the current immutable R3/PLAN/source/authority closure, the single task's 15 production paths/five concerns, all signed gateIds and **exactly one sufficient P6 §40 `criterionProofs` binding per each of eight acceptanceRefs**. Only then introduce the one executable `order-tasks` block for native independent Readiness review and explicit human sign-off; no prior fixture pass signs it.
4. After native sign-off, implement AP1–AP8 with actual exact-case V3 proof and independent minimum-change/Functional Pyramid audit. B12/A14 stays separately open for installation UAT.

**Disposition:** The test-first correction has produced a bounded **17-case qualified external baseline** (10 PASS, 7 contract RED), removed three misleading test cases, and preserved no production changes or duplicate Return tests. **Test-first proof is not fully complete** for the remaining P6 distinctions; native V3, current signed R3 material, sufficient eight-criterion bindings and human P7 approval remain unproved. The single `APPROVAL-SIMPLIFICATION` task is still **NOT READY** for executable authorization.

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
