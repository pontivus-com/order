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

**Audit result: static authority/registration traceability PASS; executable verification and native signing FAIL (not yet satisfied).** This is one bounded prospective task, not an instruction to rerun the historical `R3-REPAIR-CLOSURE` task. The exact source baseline and AP1–AP8 ownership are DESIGN §7 / PLAN §6. Registered test names establish *available historical selectors*, not coverage of unimplemented Approval corrections or passing P8 evidence.

| Acceptance / owner | Current registered or existing evidence | Unverified exact behavior required before criterion-proof sufficiency |
|---|---|---|
| B10–B11 / A01–A03; R12, AP1/AP3 | `r3-rp-settlement`, `r3-rp-recovery` prove original upstream repair/crash custody only. | Both package GETs across first intent, original base/new-target, absent/prefix/complete/published staging and refused incompatible/unknown custody; **no GET effects** and exactly one guarded restart settlement. |
| B10–B11 / A04–A06; R15–R16, AP3/AP4 | `r3-rp-approval` and `r3-rp-approval-ui` exercise direct daemon or HTTP documentation commit, not the reviewed browser toolbar. | Exact human Git consent, early observation/adoption invalidation, path-only commit, mixed baseline, deletion and hook alteration, postcondition versus unavailable readback, unrelated historical query outage. |
| B10 / A07–A08; R13–R15, AP2/AP3 | `r3-rp-approval` proves selected pending/drift/refusal/signed continuity; does not assert the new five-code boundary or internal 500. | Valid `UPDATED` source 409 versus actual source/Save diagnostic, earliest repaired stale owner, typed invalid PLAN/R3, known missing Git entry versus infrastructure loss, impossible persisted relation 500, identity conflict 409, no false writes. |
| B10–B11 / A09–A10; R17, AP5 | `r3-rp-approval-ui` exercises an Approval UI journey; `WORKBENCH-REFRESH` is an existing but not individually registered preservation case. | ID-ordered current closure, unchanged semantic hash, current non-placeholder key, unrelated Run/QA/Approval-history outage does not veto current sign-off, controlling proof outage still vetoes, stale selection cannot authorize. |
| B11 / A11; R18, AP6 | Existing `WF-J07`, `R3-RP-REVIEW`, `WF-J03` show ordinary Return, but only `r3-rp-review` is a current registered R3 selector among those cases. | Both parent and `StageDecisionRegion.canReturn` during unrelated convergence, exact source/decision/Run/linked predecessor/reached target, proved null Run, signed handback with cited QA history, real Save/adoption/mutation fence. |
| B11 / A12–A13; R19, AP7 | `r3-rp-approval`, `r3-rp-approval-ui` and existing `WF-J01` prove portions of ordinary sign-off and Execution/Complete. | Exactly submitted package/approver with late drift and unique immutable Approval/task readback after lost response; ambiguous outcome remains unproved; earlier signed then later unsigned history stays selectable without current authority. |
| B12 / A14; separate installation UAT | Historical AWB decision/Run sequence exists, but no attributed Approval error/material custody snapshot. | Actual AWB HTTP/Run/source/HEAD/Git failure and observed correction; not a pre-signing synthetic gate or historical fixture substitute. |

**Verified P7 structure.** The current source WorkItem is `defect-v2` with declared concerns `core`, `daemon`, `ui`, `verification`. The existing manifest also registers `shell`; the proposed task's physical shell corrections require explicit signed concern/scope qualification against the actual reviewed closure without rewriting the source. PLAN §6 contains one forecast `APPROVAL-SIMPLIFICATION`, AP1–AP8 ordered internal steps, `dependsOn=[]`, the relevant P3/P4/P6 references and required-deletion/preservation inventory. The full `GW-FR-211-READINESS-RETURN-CONTINUITY`, `GW-FR-212-APPROVAL-PURITY-AND-CURRENTNESS`, `GW-FR-222-APPROVAL-REVIEW-HIERARCHY`, and referenced source, Git and history authority IDs resolve in root `pontivus-order.toml [refs]`. Existing `dependency-lock`, `typecheck`, `build` and nine `r3-rp-*` verification entries are registered; **no new Approval-specific behavioral selector or executable `order-tasks` block is present**. The task's `scope`, `changeSurface`, complete concern/gate selection and exactly one nonempty `criterionProofs` binding per `acceptanceRef` are therefore **not yet provably admissible** at native P6 §§13–14/40.3. Actual source/authority membership requires the current signed R3 closure, not a document-only inference.

**External mechanical evidence boundary.** GitHub's `PR Verification` workflow associated with the reviewed HEAD reported success (run `52230623766`): dependency installation, format, lint, typecheck, build and packaging completed. Its listed job steps contained **no** new Approval-specific individual behavioral gate. This is CI evidence for the checked merge candidate, not a native P7 task verdict, signed criterion proof or B10–B12 behavioral PASS.

**Exact outstanding admission sequence.**

1. The current user request does **not** name an exact test file and target behavior; AGENTS.md §Engineering and targeted testing therefore prohibits modifying/creating tests. Independently choose the minimum source-grounded public-boundary oracles above, then obtain the prompt-level exact-file/behavior authorization. Do not force one test per table row, create a suite or inflate verification.
2. Only after permitted test authoring, register each necessary individually executable test selector in the existing manifest and review literal assertions for independence and sufficient negative/recovery evidence. Existing selector IDs must remain unchanged. No new behavioral gate may be represented as passed or registered until that work exists.
3. Recheck signed `scope`/`changeSurface`, task concern IDs (including the `shell` applicability), authority closure, all required concern and preservation gates, and exact P6 §40 `criterionProofs` binding to *registered* current gate targets. A new PLAN does not need its production fix to pass before sign-off; actual run success belongs to P8.
4. Only after those facts exist, prepare exactly one `order-tasks` task, obtain independent native R3 and human sign-off, then implement AP1–AP8 and validate the integrated candidate. Historical run results and this static review cannot sign it. Preserve B12/A14 as separately unclosed installation UAT.

**Disposition:** P7 verification work performed here resolves the **static traceability and blocker identification**, not the missing test-authoring permission, gate registration, executable task or human authority. **Implementation authorization remains NOT READY.**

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
