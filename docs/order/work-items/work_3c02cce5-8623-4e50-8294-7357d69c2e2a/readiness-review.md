<!-- Order template: delivery-r3-v2; authority: GW-DOC-LIFECYCLE-CONTEXT-V2, GW-DOC-SPECIFICATION-STANDARD-V2, GW-FR-098-READINESS-AUTHORITY-TOPOLOGY-REVIEW -->

## Readiness verdict

**NOT READY for native implementation sign-off.** The prospective `APPROVAL-SIMPLIFICATION` P7 verification was completed as a **source-and-registration audit** against `release/v0.6.0` commit `3bfa78c96eabbfd69552eac52cd3cf9a9b87b192` on 2026-12-28. Its source investigation at `95a5f3eb6a6c0483863f6465447b914730eb4127` remains pinned historical evidence. The current DESIGN/PLAN capture the proposed correction, but the executable task, adequate new behavioral gates and exact criterion-proof bindings are absent; no native human review, P8 implementation or AWB UAT is inferred. The historical repair's authorization and results below apply to that repair only.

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

**Test-first preparation authorized; native P7 sign-off NOT READY.** The six test files and ten individual gates specified by PLAN §6.4 have now been staged with independent literal oracles under the explicit user authorization. They test public Order commands/HTTP/UI and preserve existing historical repair cases. The implemented oracles cover only the stated initial assertions; PLAN §6.4 identifies additional negative/recovery variants not yet established. Registration and source presence are not test execution, passing V3, full criterion sufficiency, signed closure proof, native human authorization or P8 implementation.

| Acceptance / owner | Current registered or existing evidence | Unverified exact behavior required before criterion-proof sufficiency |
|---|---|---|
| B10–B11 / A01–A03; R12, AP1/AP3 | `r3-rp-settlement`, `r3-rp-recovery` prove original upstream repair/crash custody only. | Both package GETs across first intent, original base/new-target, absent/prefix/complete/published staging and refused incompatible/unknown custody; **no GET effects** and exactly one guarded restart settlement. |
| B10–B11 / A04–A06; R15–R16, AP3/AP4 | `r3-rp-approval` and `r3-rp-approval-ui` exercise direct daemon or HTTP documentation commit, not the reviewed browser toolbar. | Exact human Git consent, early observation/adoption invalidation, path-only commit, mixed baseline, deletion and hook alteration, postcondition versus unavailable readback, unrelated historical query outage. |
| B10 / A07–A08; R13–R15, AP2/AP3 | `r3-rp-approval` proves selected pending/drift/refusal/signed continuity; does not assert the new five-code boundary or internal 500. | Valid `UPDATED` source 409 versus actual source/Save diagnostic, earliest repaired stale owner, typed invalid PLAN/R3, known missing Git entry versus infrastructure loss, impossible persisted relation 500, identity conflict 409, no false writes. |
| B10–B11 / A09–A10; R17, AP5 | `r3-rp-approval-ui` exercises an Approval UI journey; `WORKBENCH-REFRESH` is an existing but not individually registered preservation case. | ID-ordered current closure, unchanged semantic hash, current non-placeholder key, unrelated Run/QA/Approval-history outage does not veto current sign-off, controlling proof outage still vetoes, stale selection cannot authorize. |
| B11 / A11; R18, AP6 | Existing `WF-J07`, `R3-RP-REVIEW`, `WF-J03` show ordinary Return, but only `r3-rp-review` is a current registered R3 selector among those cases. | Both parent and `StageDecisionRegion.canReturn` during unrelated convergence, exact source/decision/Run/linked predecessor/reached target, proved null Run, signed handback with cited QA history, real Save/adoption/mutation fence. |
| B11 / A12–A13; R19, AP7 | `r3-rp-approval`, `r3-rp-approval-ui` and existing `WF-J01` prove portions of ordinary sign-off and Execution/Complete. | Exactly submitted package/approver with late drift and unique immutable Approval/task readback after lost response; ambiguous outcome remains unproved; earlier signed then later unsigned history stays selectable without current authority. |
| B12 / A14; separate installation UAT | Historical AWB decision/Run sequence exists, but no attributed Approval error/material custody snapshot. | Actual AWB HTTP/Run/source/HEAD/Git failure and observed correction; not a pre-signing synthetic gate or historical fixture substitute. |

**Verified P7 structure.** The single `APPROVAL-SIMPLIFICATION` task retains AP1–AP8, fifteen existing production paths, eight resolved acceptanceRefs, relevant P3/P4/P6 authorities and the manifest-registered `core`, `shell`, `daemon`, `ui`, `verification` concerns; `shell` is path-derived and does not require changing the originating WorkItem. The original nine `r3-rp-*` entries and mechanical gates are unchanged. **Ten new individually selected Approval gate definitions now correspond to six real, authorized files**, but their pre-refactoring outcomes and complete criterion adequacy are not established; all tests must be observed and remaining §6.4 variants assessed without inflating coverage. No executable `order-tasks` block or native signed R3 material exists. The registered gate names cannot create current authorization.

**Exact pre-refactor GitHub Actions evidence (2026-12-28).** All runs below used unchanged test and production source commit `04638ab86d1ea48aa217c44149e9c67e269b1b0f` and individually selected `AP-SIM-*` test identities. Initial [run 52235819443](https://github.com/pontivus-com/order/actions/runs/52235819443) failed all 10 at missing production `dist/`. With the existing Vite build added, [run 52236072977](https://github.com/pontivus-com/order/actions/runs/52236072977) failed all 10 before the behavioral assertions because the existing browser fixture requires a real OpenCode binary at the hard-coded `/home/vagrant/.opencode/bin/opencode` path (`tests/workflow-browser-journey.test.ts:35`); stage admission checks the live model catalog (`src/daemon/stage.ts:1258–1260`, `settings-readiness.ts:321–331`). The temporary Actions-only correction provided the audited v2.4.4 GitHub release binary with verified SHA-256 `c70a43cb2fbbf9724aaba2c7fa47124f5af434f382083fab01508e08ed51c93c`, leaving the tests and product unchanged.

[Exact single-case probe 52237452853](https://github.com/pontivus-com/order/actions/runs/52237452853) then passed R1 fixture admission and **failed at the intended A01–A03 assertion**: the pending R3 package GET returned 409/`CURRENT_STATE_CONFLICT`, not the required `READINESS_PUBLICATION_PENDING` (test line 17). The final [ten-case run 52237901600](https://github.com/pontivus-com/order/actions/runs/52237901600) used the same pinned CLI, Vite build, locked dependencies and Playwright Chromium, with a separate job per registered gate:

| Gate | Actual outcome | Evidence classification |
|---|---|---|
| `approval-prerequisites` | PASS | Valid changed source refused as 409; no Approval created. |
| `approval-publication-recovery` | PASS | One publication disposition, retained inode/events on repeat recovery, package available after reviewed Git commit. |
| `approval-git-settlement` | PASS | Stale HEAD refused; updated reviewed commit admitted. |
| `approval-signoff-result` | PASS | Lost HTTP reply produced one Approval and task association; no duplicate on reload. |
| `approval-publication-read` | FAIL, 30s test timeout during second GET | **Independent single-case probe confirms the first GET's wrong 409 code**. Matrix timeout is not a second proved classification defect. |
| `approval-package-membership` | FAIL, exact array assertion | Prospective closure IDs not in required ascending ID order (`tests/approval-current-review.test.ts:28`). |
| `approval-current-review` | FAIL, 40s UI test timeout | With unrelated Approval-history GET unavailable, browser displayed `Sign-off unavailable … Package artifact proof failed` instead of a confirmed current package (`tests/approval-current-review.test.ts:40`). |
| `approval-git-toolbar` | FAIL, 35s UI test timeout | Reviewed documentation Git action remained disabled after pending publication recovery (`tests/approval-documentation-git.test.ts:16`); identify the exact gate before attributing solely to AP4. |
| `approval-return` | FAIL, 35s UI test timeout | Return action absent during package GET failure (`tests/approval-return-continuity.test.ts:12`); independently distinguish blocked parent, missing controlling proof and unrelated convergence. |
| `approval-signed-history` | FAIL, exact stage assertion | After attempted signed-authority reconciliation the fixture remained in EXECUTION, not PLAN (`tests/approval-signoff-result.test.ts:54`); establish whether the input proves the intended stale-PLAN prerequisite before treating this as an A13 defect. |

**Interpretation:** the final run has **4 green and 6 non-green individual cases**, not 6 independently proved architectural defects. The standalone A01 code mismatch and ID ordering are positive contract-level evidence. Other UI and historical failures require exact cause/eligibility attribution; timed-out cases must not be counted as passing, nor should known-invalid expected states be fossilized. No assertion or product behavior was changed to force green. The temporary workflows are removed from the final tree. Mechanical PR verification (run `52230623766`) remains independent historical build/typecheck/lint/package evidence, not new B10–B11 behavior proof.

**Exact outstanding admission sequence.**

1. **Environment prerequisite closed for Actions-only execution:** obtain the audited OpenCode 2.4.4 binary at the existing fixture path, verify its release SHA-256 and run the existing Vite build before exact cases. No test fixture edit or product refactoring is needed for R1 admission. Preserve the six exact case files, source baseline and registered gate identities; do not interpret parallel test timeouts as independently proved defects. If making that nonportable fixture assumption permanent, obtain separate exact-file/behavior authorization under AGENTS.md before changing an existing test.
2. Close only the independently necessary uncovered negative/recovery variants listed in PLAN §6.4, maintaining its exact-file permission and test-design limits. Reaudit registration and each criterion's real proof sufficiency; a selector alone is not a V3 proof.
3. Prove the selected current R3 committed closure, one-task signed scope/concern/gate/§40 `criterionProofs`, and prepare exactly one executable PLAN block for independent native R3/human sign-off only when verified sufficient. No implementation, sign-off or success is inferred from test preparation.
4. After native sign-off implement AP1–AP8 and execute the permitted individual gates; B12/A14 remains real-installation UAT.

**Disposition:** The shared CI fixture prerequisite was corrected **without source or test edits**, and exact pre-refactor case results were recorded: four passes, six failures with qualified attribution, plus a separately reproduced A01 diagnostic mismatch. B10–B11 coverage gaps, criterion adequacy, current signed material, one executable P7 task and native human sign-off remain outstanding. No production refactoring was authorized or performed; implementation authorization remains **NOT READY**.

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
