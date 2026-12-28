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

**Test-first correction and exact-case execution assessed; P7 native sign-off NOT READY.** Six authorized files now contain eleven literal test cases, including one distinct document-only prerequisite. GitHub Actions confirms six passing cases, four contract-specific failures and one Return timeout without an independently established control-state cause. The invalid signed-history expectation and stale browser Git-toolbar prerequisite have been corrected and pass. These outcomes are not native V3 results or complete P6 §40 criterionProofs.

| Acceptance / owner | Current registered or existing evidence | Unverified exact behavior required before criterion-proof sufficiency |
|---|---|---|
| B10–B11 / A01–A03; R12, AP1/AP3 | `r3-rp-settlement`, `r3-rp-recovery` prove original upstream repair/crash custody only. | Both package GETs across first intent, original base/new-target, absent/prefix/complete/published staging and refused incompatible/unknown custody; **no GET effects** and exactly one guarded restart settlement. |
| B10–B11 / A04–A06; R15–R16, AP3/AP4 | `r3-rp-approval` and `r3-rp-approval-ui` exercise direct daemon or HTTP documentation commit, not the reviewed browser toolbar. | Exact human Git consent, early observation/adoption invalidation, path-only commit, mixed baseline, deletion and hook alteration, postcondition versus unavailable readback, unrelated historical query outage. |
| B10 / A07–A08; R13–R15, AP2/AP3 | `r3-rp-approval` proves selected pending/drift/refusal/signed continuity; does not assert the new five-code boundary or internal 500. | Valid `UPDATED` source 409 versus actual source/Save diagnostic, earliest repaired stale owner, typed invalid PLAN/R3, known missing Git entry versus infrastructure loss, impossible persisted relation 500, identity conflict 409, no false writes. |
| B10–B11 / A09–A10; R17, AP5 | `r3-rp-approval-ui` exercises an Approval UI journey; `WORKBENCH-REFRESH` is an existing but not individually registered preservation case. | ID-ordered current closure, unchanged semantic hash, current non-placeholder key, unrelated Run/QA/Approval-history outage does not veto current sign-off, controlling proof outage still vetoes, stale selection cannot authorize. |
| B11 / A11; R18, AP6 | Existing `WF-J07`, `R3-RP-REVIEW`, `WF-J03` show ordinary Return, but only `r3-rp-review` is a current registered R3 selector among those cases. | Both parent and `StageDecisionRegion.canReturn` during unrelated convergence, exact source/decision/Run/linked predecessor/reached target, proved null Run, signed handback with cited QA history, real Save/adoption/mutation fence. |
| B11 / A12–A13; R19, AP7 | `r3-rp-approval`, `r3-rp-approval-ui` and existing `WF-J01` prove portions of ordinary sign-off and Execution/Complete. | Exactly submitted package/approver with late drift and unique immutable Approval/task readback after lost response; ambiguous outcome remains unproved; earlier signed then later unsigned history stays selectable without current authority. |
| B12 / A14; separate installation UAT | Historical AWB decision/Run sequence exists, but no attributed Approval error/material custody snapshot. | Actual AWB HTTP/Run/source/HEAD/Git failure and observed correction; not a pre-signing synthetic gate or historical fixture substitute. |

**Verified P7 structure (static gate audit, commit `e1d4ff4`).** The prospective single `APPROVAL-SIMPLIFICATION` task retains AP1–AP8, fifteen forecast production paths, eight resolved acceptanceRefs and the existing `core`, `shell`, `daemon`, `ui`, `verification` concerns. All **eleven Approval selectors** resolve to exact case names; their individual 45–70-second manifest timeouts are valid, and all seven `materialRefs` per selector resolve to repository files. The five concerns require exactly the existing `dependency-lock`, `typecheck` and `build` mechanical gates; the nine historical `r3-rp-*` gates are unchanged. Source material still enters PLAN/R3 through `src/daemon/authority.ts:969–982`, requiring renewed review after the test and manifest revisions. This resolves **registration and material-path integrity only**: it does not prove Chromium, built `dist/` or the literal OpenCode fixture path in an actual native V3 candidate, sufficiently bind eight criteria, establish the current immutable R3 closure, or sign a task. No executable `order-tasks` block or native human sign-off exists.

**GitHub Actions evidence (2026-12-28).** Historical baseline [run 52235819443](https://github.com/pontivus-com/order/actions/runs/52235819443) lacked `dist/`; [run 52236072977](https://github.com/pontivus-com/order/actions/runs/52236072977) lacked the fixture's required OpenCode binary. After provisioning verified OpenCode 2.4.4 and the existing browser build, [run 52237901600](https://github.com/pontivus-com/order/actions/runs/52237901600) produced four green/six non-green cases on commit `04638ab`. After the authorized six-file corrections, [run 52248583090](https://github.com/pontivus-com/order/actions/runs/52248583090) executed eleven individually selected cases against `04e455c`, with one targeted retry confirming `approval-prerequisites` PASS. [Focused run 52249362884](https://github.com/pontivus-com/order/actions/runs/52249362884) replayed only the document-only prerequisite and Return on `b29d487`: the former confirmed unchanged Approval membership and the wrong 409 code; the latter still timed out before a specific control failure could be established. The original first-GET mismatch was independently reproduced in [run 52237452853](https://github.com/pontivus-com/order/actions/runs/52237452853). These are real external CI observations but not native signed-candidate V3 evidence.

The qualified current eleven-case disposition (GitHub Actions case identities and outcomes; actual candidate V3 remains unproved) is:

| Gate | Actual outcome | Evidence classification |
|---|---|---|
| `approval-prerequisites` | PASS (targeted retry) | Valid changed source returns 409 `CURRENT_STATE_CONFLICT` with null semantic diagnostics; no Approval created. Original case's initial overall timeout is not product-failure proof. |
| `approval-prereq-documentation` | RED — confirmed AP3 prerequisite classification | Uncommitted WorkItem-only documentation with zero Git blockers returns 409 `CURRENT_STATE_CONFLICT` rather than required `DOCUMENTATION_COMMIT_REQUIRED`; exact Approval membership is unchanged on GET. |
| `approval-publication-recovery` | PASS | One adopted disposition, retained inode/events after repeat recovery, package admitted following reviewed Git commitment. |
| `approval-git-settlement` | PASS | A stale HEAD is refused; an explicitly re-reviewed HEAD admits the existing path-scoped command. |
| `approval-signoff-result` | PASS | Lost HTTP response persists one immutable Approval and matching execution task without blind resubmission. |
| `approval-publication-read` | RED — confirmed AP1–AP3 error | Both read-only package GETs returned 409 `CURRENT_STATE_CONFLICT`, not `READINESS_PUBLICATION_PENDING`, after R3 ACCEPT; Run events, decisions and target bytes remained unchanged. No second-GET timeout in the corrected case. |
| `approval-package-membership` | RED — confirmed AP3 | `observeSignoffPackageArtifacts` returns valid closure in non-ID order (`src/daemon/approval-authority.ts:1442–1462`); the canonical unique-ID sort expectation remains red. |
| `approval-current-review` | RED — confirmed AP5 | Unrelated `/approvals` history failure still flows through `WorkItemWorkspace.tsx` as current package proof failure, preventing sign-off; its separate controlling-proof-loss assertion is not reached until this defect is corrected. |
| `approval-git-toolbar` | PASS — test prerequisite corrected | Following recovery, an explicitly eligible Git status and browser reload admit actual human Git consent, WorkItem-only commit and unchanged unrelated staged content. Earlier disabled-toolbar timeout was not independent proof of an AP4 defect. |
| `approval-return` | RED — unqualified locator/fixture result | Persisted AWAITING_SIGNOFF/ACTIVE and latest R3 ACCEPT are asserted, but three executions timed out before establishing the exact browser Return guard or persisted decision; most recent isolated case reached its 55-second bound. Do not classify as AP6 product defect without current controlling-state and browser proof. |
| `approval-signed-history` | PASS — invalid oracle corrected | Signed reconciliation retains BLOCKED EXECUTION and exact Approval; explicit human Return reaches PLAN/ACTIVE while historical Approval remains readable and current Approval becomes null. |

**P7 adjudication:** eleven individually registered cases were exercised: six GREEN, four independently demonstrated contractual RED (pending-publication code on both GETs; document-only commitment code; ID order; unrelated-history current-Review veto) and one unqualified Return timeout. The signed-history correction and Git-toolbar requalification have passed and must not remain listed as product defects. No production correction has been implemented; these red cases are expected test-first evidence, not P8 failures. Missing negative/recovery variants in PLAN §6.4, native V3 environment, authoritative material review and criterion sufficiency remain open. The temporary Actions workflow is removed from the final tree.

**Exact outstanding admission sequence.**

1. The authorized six-file corrections and one justified new document-only selector are committed, size-bounded and independently executed. Retain the six legitimate passing cases and four contract RED cases; no further edit may weaken their expected outcomes. Return still requires a causally observed current browser/decision-admission state, and any new test edit requires exact-file/target authorization under AGENTS.md.
2. Close only indispensable uncovered negative/recovery cases from PLAN §6.4; existing cases do not prove incompatible publication custody, failed postcommit readback, impossible internal closure/500, ambiguous sign-off readback or signed-then-unsigned current selection. **Native candidate mismatch proved on 2026-12-28:** the connected Vagrant `order/` checkout's local and `origin/release/v0.6.0` refs both point to `78c18ca0`, whereas the reviewed GitHub branch points to `c6859263` (this review's source); the connected tree lacks all six Approval test files and retains the older 414-line manifest. A nonempty `/home/vagrant/.opencode/bin/opencode` file exists, but its executable version, native Chromium and `dist/` have not been qualified. **Synchronize the existing authorized checkout—no clone/worktree—and recheck its exact HEAD/material before any V3 claim.** Then prove dependency installation, build, browser and CLI inputs and run the signed gates in dependency order under their bounded timeouts. GitHub Actions fixture provisioning is not native V3 proof; the historical ten-case durations are not a universal five-minute V3 limit.
3. Only after every selected test is independently adequate and executable, reconcile the current immutable R3/PLAN/source/authority closure, the single task's 15 production paths/five concerns, all signed gateIds and **exactly one sufficient P6 §40 `criterionProofs` binding per each of eight acceptanceRefs**. Only then introduce the one executable `order-tasks` block for native independent Readiness review and explicit human sign-off; no prior fixture pass signs it.
4. After native sign-off, implement AP1–AP8 with actual exact-case V3 proof and independent minimum-change/Functional Pyramid audit. B12/A14 stays separately open for installation UAT.

**Disposition:** Six test files and eleven individually bound gate selectors now have verified GitHub Actions baseline results: six passes, four actionable product RED cases and one Return case with insufficient browser evidence. The test-first correction phase is complete for these authorized files, not for the entire A01–A13 proof matrix. Native V3 readiness, the refreshed committed PLAN/R3 closure, sufficient §40 criterionProofs and explicit human sign-off remain unproved; the single `APPROVAL-SIMPLIFICATION` task is **NOT READY** for executable authorization. No production refactoring was performed.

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
