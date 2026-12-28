<!-- Order template: defect-plan-v2; authority: GW-DOC-LIFECYCLE-CONTEXT-V2, GW-DOC-CANONICAL-CONTRACTS-V2, GW-DOC-SPECIFICATION-STANDARD-V2 -->
# Implementation plan — R3 Readiness repair and Approval closure

**Implementation baseline.** The operator explicitly authorized implementation outside native sign-off, including the eight named repair cases and nine individual test runs in §3. Commit `89ef1cea` implements the task on `release/v0.6.0`. The [readiness assessment](readiness-review.md) records the evidence and its limits. This plan grants no further execution or test-edit permission.

**Authority:** solution-design.md is the WorkItem DESIGN; requirements.md its functional dispositions; GW-DOC-CANONICAL-CONTRACTS §§6, 11–12, 18 and 34.5 own exact P6 behavior. §5 retains the original, previously implemented R3-repair task and gate provenance; §6 now defines the **separate not-yet-executed Approval end-to-end correction task**. That task is not signed or independently verified by the earlier nine gates. The §5 task is retained below as historical JSON, **not** as an executable `order-tasks` block: the document is deliberately not ready for new native signing until §6's current task/gates are registered and replaces it. Neither the old task nor §6 is authorized for execution by this document edit. This plan does not replace the separate main 0.6.0 campaign WorkItem's plan.

## 1. Original R3-repair task — retained implementation provenance

The R3 proposal, human consent, physical writer/evidence, single transaction, recovery, repaired authority and Approval currentness are one cumulative semantic/effect change. Internal I1–I7 are ordered implementation checkpoints, **not** independent signed tasks or substitute Approval authority. Implement only the existing §11.2 design, no new state, second publisher, Stage Save repair, auto phase transition, compatibility branch or framework.

**Source forecast and actual scope.** The implementation commit changed exactly the 19 production paths and four test paths in §5. It revised the three repair, recovery and sign-off files and added `tests/workflow-r3-repair-review.test.ts`. It left `tests/workflow-browser-journey.test.ts`, the existing `LC-P04` input case, `src/daemon/run-evidence.ts`, `src/shell/runtime.ts` and `src/core/provider-contract.ts` unchanged. P3/P4/P6, WorkItem documents and the verification manifest remain outside the implementation task. Changes to semantic ownership or public contracts require DESIGN/PLAN review under `GW-DOC-MINIMUM-CHANGE`.

### Delegation within R3-REPAIR-CLOSURE

Under `GW-DOC-AGENT-OPERATING-RULES` and `GW-DOC-PUBLIC-REPOSITORY-DELIVERY` §2, the parent pins the authorized `release/v0.6.0` HEAD and grants two persistent specialists exclusive paths in the existing checkout. Both edit in place. Use only the paths listed in §5, subject to §3 test authorization.

| Specialist | Production paths within §5 | Test files within §5 |
|---|---|---|
| A — admission, history and Workbench | All scoped core, installer and UI files plus daemon `stage.ts`, `stage-prompt.ts`, `run-history.ts` and `stage-feedback.ts` | `stage-readiness-repair.test.ts`, `workflow-r3-repair-review.test.ts` |
| B — publication, recovery and authority | All remaining scoped daemon files, including `coordinator.ts` | `stage-publication-recovery.test.ts`, `workflow-r3-signoff-return.test.ts` |

The read-only scheduling sub-agent tracks §2 dependencies, checkpoints and the shared §3 verification budget. It dispatches work by step, path grant and relevant authority references. Specialists resolve their required authorities and proceed autonomously on disjoint work within each step. A supplies B with the admission and consent signatures in I1–I2. B supplies A with the settlement evidence and Approval outcomes needed in I4–I5. Share changed symbols and blockers as soon as they affect the other specialist. At checkpoints report only changed paths, evidence references and unresolved issues.

The scheduler routes corrections to the owning specialist and performs no edits or Git integration. Once writers stop, the parent acts as integration coordinator for the combined diff audit, staging, commit and milestone publication. Independent review remains separate under I7.

## 2. Ordered implementation steps and independent exit proofs

| Step | Existing sources and exact change | Exit proof |
|---|---|---|
| I1 — finding/request and first proposal | `src/core/stage-admission.ts`, `src/daemon/proposal-publication.ts`, `src/daemon/stage.ts`, `src/daemon/stage-prompt.ts`, `ui/src/ReadinessWorkspace.tsx`: expose existing-action **Request correction proposal**, send OPEN input referencing exact current R3 finding event id, not null-id chat; derive first upstream tuple only from that productive trigger and current target. Preserve original turn-time historical qualification separately from actionable current head and ordinary same-stage/GOVERNANCE roles. | V01/V02: request versus discussion, first proposal, historical reject/revision and stale/foreign refusal. |
| I2 — typed input/consent | `src/core/contracts.ts`, `src/core/stage-admission.ts`, `src/core/canonical.ts`, `src/daemon/stage-settlement.ts`, `src/daemon/run-history.ts`, `src/daemon/stage-feedback.ts`, `src/daemon/stage.ts`, `src/installer/legacy-conversion.ts`, `ui/src/ReadinessWorkspace.tsx`, `ui/src/WorkItemContext.tsx`: pure ordered-history classifier distinguishes finding-bound *productive* input, ordinary required/question/chat, and proposal-bound nonproductive consent/intent. The guarded repair command co-commits exact `HUMAN_INPUT_RECEIVED.text = parsed justification` without normalization; remove UI `submitRunInput` consent and obsolete `stageRunInputRefusal` repair bypass. Every historical/current trigger consumer uses the one classifier. | V01/V03/V06/V12: permitted request, no consent provider turn, retained historical capture, exact original rationale. |
| I3 — guards, writer, dependency identity | `src/daemon/server.ts` calls the new guarded `src/daemon/stage-settlement.ts:submitReadinessRepair` wrapper: WorkItem guard then exact-path repository guard, once. Its unlocked body calls `src/daemon/proposal-publication.ts:adoptArtifactProposalUnlocked`; cold reconciliation keeps the existing `settleArtifactProposal` guarded wrapper and invokes the same unlocked settlement. Retire `src/daemon/artifact-commands.ts:repairReadinessArtifact` only for new repairs. After exact postimage/evidence, prepare authority with `materializeArtifacts=false` and retain/reverify immutable Order-source bytes before SQL. In **one final transaction**, preserve each selected receipt/conformance-bound upstream lifecycle ArtifactRef by its exact persisted id, refusing equivalent-snapshot substitution; resolve/store only provisional supporting material by complete snapshot, and insert edges with those persisted ids alongside ADOPTED/receipt/conformance/Run retirement. No nested guard or preliminary DB dependency effects. | V04/V05/V06/V12: actual foreign-key-valid closure, crash recovery, exact justification, single writer and unchanged ordinary Save. |
| I4 — historical and current authority | `src/core/stage-admission.ts`, `src/core/workflow-observation.ts`, `src/daemon/authority.ts`, `src/daemon/run-history.ts`, `src/daemon/stage-feedback.ts`, `src/daemon/coordinator.ts`, `src/daemon/stage.ts`: verify each prior upstream proposal at its original finding/request turn for feedback only; actionable head/receipt uses present identity. Select latest applicable owner receipt with exact persisted dependency closure/conformance/evidence, never first hash/Run; keep original R3 phase epoch for fresh independent terminal-predecessor Run. Remove redundant coordinator interpretation. | V02/V07/V08 plus rejected/superseded history, sequential repair and changed-source/Return negatives. |
| I5 — Approval and UI | `src/daemon/approval-authority.ts`, `src/daemon/stage-prompt.ts`, `ui/src/ReadinessWorkspace.tsx`, `ui/src/WorkItemWorkspace.tsx`: pending accepted R3 publication is unsettled effect, not automatic staleness; sign-off exact current committed package only; show classified actual failure/recovery through existing workbench primitives. No GET-side reconciliation or UI authority. | V09/V10/V11: phase held, exact sign-off/refusal, useful failure action. |
| I6 — authorized behavioral verification (P8) | After implementation, run only the **individually named** `r3-rp-*` test identities declared in §3, never a multi-file regression command. Any test edit requires a separate current user instruction naming its exact file and targeted behavior; the signed task does not grant permission. Preserve prior legitimate tests and no new fixture framework. | Actual exact-case V01–V12 results and immutable V3 gate evidence, never presumed P7 proof. |
| I7 — integrated architecture/QA | Audit one cohesive implementation diff against semantic owners, pure core/daemon/shell/browser direction, single physical writer, actual source/test scope and minimum change. P8 uses the existing mechanical `dependency-lock`/`typecheck`/`build` gates and only exact behavior gates admitted in the **pre-signoff §3 verification contract**, with V4/V6 semantic review and V7 invalidation rules. This documentation authorizes no test execution or implementation. | Actual signed criterion-specific P8 evidence and independently judged minimum-sufficient result, never asserted in advance. |

**Architecture checkpoint:** after I2, before I3, prove the single productive-request/consent interpretation. After I3, before I4, verify the implemented WorkItem/path guard transfer, one writer, physical evidence, persisted dependency identity, atomic settlement and interrupted-intent recovery. After I4, before I5, prove latest-receipt precedence and original R3 human epoch. A divergence returns to owning DESIGN/PLAN; it cannot be patched by another fallback or semantic owner.

## 3. Verification ownership and limits

Each `r3-rp-*` entry in `pontivus-order.toml [verification]` selects one named Bun test by literal path and anchored `--test-name-pattern`. The nine timeouts total **260 seconds**, excluding setup, retries, `dependency-lock`, `typecheck` and `build`. The table sets proof obligations. Assess the actual assertions and non-skipped results against each obligation separately. A missing or skipped case earns no credit.

| Gate / exact test identity | Test file | Required public-boundary oracle |
|---|---|---|
| `r3-rp-input` — `LC-P04 input binds OPEN or the exact required question` | `tests/stage-command-input.test.ts` — existing, unchanged | `GW-FR-204`: one correct required-input answer, no duplicate/foreign/null bypass and no human phase decision; ordinary input remains productive (V03 preservation). |
| `r3-rp-proposal` — `R3-RP-PROPOSAL` | `tests/stage-readiness-repair.test.ts` | Current finding-bound request produces the *first* exact upstream proposal with zero prior CREATED; ordinary discussion/foreign finding cannot; rejected/superseded prior proposal remains lawful history but not the current actionable head (V01/V02). |
| `r3-rp-consent` — `R3-RP-CONSENT` | `tests/stage-readiness-repair.test.ts` | Guarded repair Accept creates the exact same-Run nonproductive consent+intent with byte-exact rationale and no provider turn/Stage Save; stale/foreign/busy Accept refuses without effects. Reject itself disposes only the current proposal; a subsequent revision request remains ordinary productive input. Neither Reject nor ordinary chat writes artifact bytes or creates repair consent, publication intent or receipt (V03/V06). |
| `r3-rp-settlement` — `R3-RP-SETTLEMENT` | `tests/stage-publication-recovery.test.ts` | Actual postimage and physically reread evidence, exact persisted receipt-bound lifecycle ids despite equivalent snapshots, persisted provisional supporting material and FK-valid dependency closure; one ADOPTED/receipt/conformance/Run settlement (V04). |
| `r3-rp-recovery` — `R3-RP-RECOVERY` | `tests/stage-publication-recovery.test.ts` | C0–C4 interruption, already-written postimage/evidence, lost response and duplicate return preserve original intent/text/receipt once; changed source/mode/identity refuses, and ordinary same-stage/GOVERNANCE publication plus historical Stage Save remain lawful (V05/V06/V12). |
| `r3-rp-review` — `R3-RP-REVIEW` | `tests/workflow-r3-signoff-return.test.ts` | Readiness reached history and exact typed upstream owner/reason survive lawful Return and repeated repair; only the latest applicable owner/conformance/evidence wins. Original R3 human epoch admits fresh independent review and Advance without inherited model PASS (V07/V08). |
| `r3-rp-approval` — `R3-RP-APPROVAL` | `tests/workflow-r3-signoff-return.test.ts` | Pending accepted R3 publication retains phase and blocks sign-off; only the exact recovered, current committed package signs, while material drift/uncommitted PLAN/R3/source refuses without GET mutation. Successful sign-off preserves the original signed task identities and lawful EXECUTION admission, without fabricating task progress or altering existing execution authority (V09/V10/V12). |
| `r3-rp-readiness-ui` — `R3-RP-READINESS-UI` | `tests/workflow-r3-repair-review.test.ts` | Readiness prioritizes required input, then the current verdict, finding and package over Run history. Ordinary discussion cannot grant the finding-specific **Request correction proposal** action’s authority. Once the proposal is visible, mark the **Accept-through-settlement interval** and click **Accept** once. In that interval, observe exactly one `POST /api/work-items/:id/readiness-repair` for the proposal and zero `POST /api/runs/:runId/input` requests. The earlier finding-bound proposal-request input is required and is outside this interval. Verify one matching consent/intent pair and receipt with the exact rationale, no additional provider turn and no Stage Save. Failed or blocked review shows the classified diagnostic and admissible action (V01/V03/V11). |
| `r3-rp-approval-ui` — `R3-RP-APPROVAL-UI` | `tests/workflow-r3-repair-review.test.ts` | Approval shows exact package meaning/scope and adjacent sign-off, never treats pending/changed material as current or authorizes an unreviewed package (V09/V10). |

The six `criterionProofs` in §5 bind the nine individual invocations. `LC-P04` covers preservation of existing input behavior only. Review B01–B09 and V01–V12 against the literal assertions under `GW-DOC-VALIDATION-STANDARD` §6.1, including fixture independence and file limits. Apply `GW-DOC-AGENT-OPERATING-RULES` to any further edits or runs. Signed verification still requires current reviewer evidence under `GW-DOC-CANONICAL-CONTRACTS` §§13/38/40 and independent V4/V6/V7 review.

## 4. Original repair completion and execution boundary

Completion requires evidence that the operator can request a first finding-qualified correction, consent once without provider replay, recover original intent and evidence, independently review the repaired package and sign only its exact committed baseline. Negative cases must exclude hidden writes, duplicate receipts and AI phase choices.

Implementation targets the Order product repository. The Pontivus AWB WorkItem identified in `research.md` supplies the example only. Its decisions cannot authorize this repair, and its repository and database are outside the change surface. Do not look for this product defect under an `order` project in the example installation.

Native execution still requires the human decisions and exact package Approval under `GW-DOC-WORK-LIFECYCLE`. Neither the operator override nor repository publication records those decisions.

## 5. Historical R3-repair P7 task block — do not re-execute

The following is the original already-implemented task record, retained for traceability and not current execution admission.

```json
{
  "version": 1,
  "tasks": [
    {
      "id": "R3-REPAIR-CLOSURE",
      "objective": "Close exact finding-qualified R3 repair proposal admission, separate human confirmation, single crash-safe publication intent and receipt, fresh R3 review, and current Approval authority without an additional lifecycle state or writer.",
      "dependsOn": [],
      "scope": [
        "src/core/contracts.ts",
        "src/core/stage-admission.ts",
        "src/daemon/proposal-publication.ts",
        "src/daemon/stage-settlement.ts",
        "src/daemon/artifact-commands.ts",
        "src/daemon/stage.ts",
        "src/daemon/stage-prompt.ts",
        "src/daemon/authority.ts",
        "src/daemon/approval-authority.ts",
        "ui/src/ReadinessWorkspace.tsx",
        "ui/src/WorkItemWorkspace.tsx",
        "tests/stage-readiness-repair.test.ts",
        "tests/stage-publication-recovery.test.ts",
        "tests/workflow-r3-signoff-return.test.ts",
        "tests/workflow-r3-repair-review.test.ts",
        "src/core/canonical.ts",
        "src/core/workflow-observation.ts",
        "src/daemon/run-history.ts",
        "src/daemon/stage-feedback.ts",
        "src/daemon/coordinator.ts",
        "src/daemon/server.ts",
        "src/installer/legacy-conversion.ts",
        "ui/src/WorkItemContext.tsx"
      ],
      "exclusions": [],
      "acceptanceRefs": [
        "GW-FR-204-EXACT-HUMAN-INPUT-OWNERSHIP",
        "GW-FR-207-PROPOSAL-AUTHORITY-BOUNDARY",
        "GW-FR-211-READINESS-RETURN-CONTINUITY",
        "GW-FR-212-APPROVAL-PURITY-AND-CURRENTNESS",
        "GW-FR-221-READINESS-REVIEW-HIERARCHY",
        "GW-FR-222-APPROVAL-REVIEW-HIERARCHY"
      ],
      "changeSurface": [
        "src/core/contracts.ts",
        "src/core/stage-admission.ts",
        "src/daemon/proposal-publication.ts",
        "src/daemon/stage-settlement.ts",
        "src/daemon/artifact-commands.ts",
        "src/daemon/stage.ts",
        "src/daemon/stage-prompt.ts",
        "src/daemon/authority.ts",
        "src/daemon/approval-authority.ts",
        "ui/src/ReadinessWorkspace.tsx",
        "ui/src/WorkItemWorkspace.tsx",
        "tests/stage-readiness-repair.test.ts",
        "tests/stage-publication-recovery.test.ts",
        "tests/workflow-r3-signoff-return.test.ts",
        "tests/workflow-r3-repair-review.test.ts",
        "src/core/canonical.ts",
        "src/core/workflow-observation.ts",
        "src/daemon/run-history.ts",
        "src/daemon/stage-feedback.ts",
        "src/daemon/coordinator.ts",
        "src/daemon/server.ts",
        "src/installer/legacy-conversion.ts",
        "ui/src/WorkItemContext.tsx"
      ],
      "gateIds": [
        "dependency-lock",
        "typecheck",
        "build",
        "r3-rp-input",
        "r3-rp-proposal",
        "r3-rp-consent",
        "r3-rp-settlement",
        "r3-rp-recovery",
        "r3-rp-review",
        "r3-rp-approval",
        "r3-rp-readiness-ui",
        "r3-rp-approval-ui"
      ],
      "criterionProofs": [
        {
          "acceptanceRef": "GW-FR-204-EXACT-HUMAN-INPUT-OWNERSHIP",
          "targets": [
            { "kind": "GATE", "id": "r3-rp-input" },
            { "kind": "GATE", "id": "r3-rp-consent" },
            { "kind": "GATE", "id": "r3-rp-readiness-ui" }
          ]
        },
        {
          "acceptanceRef": "GW-FR-207-PROPOSAL-AUTHORITY-BOUNDARY",
          "targets": [
            { "kind": "GATE", "id": "r3-rp-proposal" },
            { "kind": "GATE", "id": "r3-rp-consent" },
            { "kind": "GATE", "id": "r3-rp-readiness-ui" },
            { "kind": "GATE", "id": "r3-rp-settlement" }
          ]
        },
        {
          "acceptanceRef": "GW-FR-211-READINESS-RETURN-CONTINUITY",
          "targets": [
            { "kind": "GATE", "id": "r3-rp-settlement" },
            { "kind": "GATE", "id": "r3-rp-recovery" },
            { "kind": "GATE", "id": "r3-rp-review" }
          ]
        },
        {
          "acceptanceRef": "GW-FR-212-APPROVAL-PURITY-AND-CURRENTNESS",
          "targets": [
            { "kind": "GATE", "id": "r3-rp-approval" }
          ]
        },
        {
          "acceptanceRef": "GW-FR-221-READINESS-REVIEW-HIERARCHY",
          "targets": [
            { "kind": "GATE", "id": "r3-rp-readiness-ui" }
          ]
        },
        {
          "acceptanceRef": "GW-FR-222-APPROVAL-REVIEW-HIERARCHY",
          "targets": [
            { "kind": "GATE", "id": "r3-rp-approval-ui" }
          ]
        }
      ],
      "authorityRefs": [
        "GW-DOC-CANONICAL-CONTRACTS",
        "GW-DOC-LIFECYCLE-CONTEXT",
        "GW-DOC-MINIMUM-CHANGE",
        "GW-DOC-TECHNICAL-ARCHITECTURE",
        "GW-DOC-VALIDATION-STANDARD",
        "GW-DOC-WORK-LIFECYCLE",
        "GW-DOC-WORKBENCH-UX"
      ],
      "concernIds": [
        "core",
        "daemon",
        "ui",
        "verification"
      ]
    }
  ]
}
```

## 6. Approval end-to-end closure — prospective P7 correction task

**Status:** DESIGN §7 and canonical GW-FR-212/P6 §34.5 now specify the change; implementation and sign-off are **not** authorized by the old R3 task or its tests. The historical §5 JSON task record covers work already implemented in code and is no longer executable. The next native plan-signing preparation must create exactly one **new** `order-tasks` block for the §6 correction task below, once its six proposed gates have been registered under `pontivus-order.toml [verification]` and independently assessed for criterion sufficiency. Do not reactivate, append to, or re-run the historical task. No manifest, test or production files are changed by this documentation step.

### 6.1 One bounded task and serial implementation checkpoints

**Task identity:** `APPROVAL-END-TO-END-CLOSURE`. One cumulative P7 implementation task, no predecessor execution dependency: the previously implemented R3-repair code is the physical baseline, not a pending task to execute again. The implementation must not reopen S0–S7 admission/evidence/receipt mechanics without a demonstrated new defect. Existing Workbench, package publisher, HTTP envelope, lifecycle/Approval and Git owners remain authoritative; no lifecycle/status/DTO/schema/store/endpoint/framework is introduced.

| Step | Assigned source owner; required change and negative boundary | Exit proof |
|---|---|---|
| AP0 — pin actual incident and current baseline | Inspect Pontivus AWB `work_f815f6b2-ae39-4e85-b5c8-3bf5c4545001` via actual connected installation only if available; record WorkItem stage/status, current R3 decisions/events, exact pending publication, `GET signoff-package` status/code/safe message, `documentation-git-status`, HEAD/material paths and current closure. Reproduce an equivalent specific failure in the existing fixture if the installation is inaccessible. **Do not** modify AWB evidence or infer its root cause from the generic text. | A14 source attribution or explicitly `BLOCKED: installation evidence unavailable`; synthetic proof is not AWB closure. This is diagnostic, not a new code owner. |
| AP1 — canonical P6 failure predicates | `src/daemon/approval-authority.ts` and existing `src/daemon/server.ts:classifyHttpFailure`: implement the five GW-DOC-CANONICAL-CONTRACTS §34.5 error codes at the *exact* predicates. Distinguish recoverable accepted R3 publication, proved permanent conflict, exact documentation-commit-eligible differences, unrelated baseline mismatch and genuinely invalid PLAN/task/reference/criterion input. Preserve existing stale/source/internal/transport codes; never string-match errors or let a GET publish. | A01–A03, A04, A06–A08: correct code/message, no side effects, exact owner and ordering. |
| AP2 — original publisher custody | First inspect `src/daemon/proposal-publication.ts` and `src/daemon/coordinator.ts` for the held-intent case where background reconciliation discards a local failure. Reuse read-only proof of the original intent/base/mode/postimage and surface it via AP1 without creating a persisted error ledger; modify those files **only if** genuinely necessary to distinguish or recover a proved failing original intent. On external restoration of exact admissible file/mode/evidence, settle once through the original guarded publisher; otherwise retain the held action and real prerequisite. | A02–A03; across coordinator restart, no duplicate intent/write, no GET mutation, no false pending/ready status. |
| AP3 — documentation-Git and package eligibility | Reuse `ui/src/documentation-git.tsx` and daemon `documentation-git-status` for exact WorkItem paths/HEAD/blockers. Expose save-to-Git as the existing guarded toolbar action; detect when required material is outside its scope, or missing local identity/detached HEAD/unmerged/ignored/active Run, rather than offering an impossible commit. Following actual user-reviewed commit, refresh WorkItem/refs/package/closure without trusting the prior cached package hash. | A04–A06; no automatic commit, no unrelated path inclusion and no false Git-only advice. |
| AP4 — Approval state, review and recovery | `ui/src/WorkItemWorkspace.tsx`, `ui/src/useWorkItemObservation.ts`, `ui/src/SignoffReview.tsx`: consume the typed server response and documentation status in one existing current-attention/Review presentation. Preserve A0–A8 precedence, explicit historical material and the operator's approver input/selection; show actual exact prerequisite, disabled sign-off and lawful existing action. A package GET retry is **observation only**. Remove the all-historical-RunEvent success gate for sign-off **only after** proving that the authoritative current R3 receipt, unsettled effect and exact package+closure proof remain sufficient; do not trust placeholders. `ui/src/ActivityWorkspace.tsx`/`src/core/stage-admission.ts` change only if a demonstrated Return-admission flaw prevents lawful human Return. | A04–A11, A13; stale hash/race/cached old Approval/historical Return negatives, no second primary action or browser domain authority. |
| AP5 — exact sign-off / lifetime | Revalidate in the existing `src/daemon/approval-authority.ts` transaction the unchanged canonical source, HEAD, conformed repaired material, task/criterion binding, package hash and effect drainage. Preserve one immutable Approval/task set, transition to EXECUTION and signed automatic admission. Existing guards already covering these must be reused, **not rewritten**. A duplicate response, stale command or changed HEAD must refuse without duplicate effects. | A11–A13; no second Approval, lost-response safe recovery and historically correct unsigned vs signed inspection. |
| AP6 — independent proof and audit | Register only the six exact selectors in §6.2 during the separate pre-signoff manifest/task preparation, then author their exact test files **only upon a current user instruction naming each file and target behavior** under AGENTS.md. Run separately, not in an omnibus suite. Evaluate changed code via focused mechanical checks, review pure core/daemon/HTTP/browser direction, then exercise native AWB UAT if available. | A01–A14 mapped; independent P3/P4/P6 architecture audit and explicit R3 readiness sign-off; no automatic claim of PASS. |

**Dependencies:** AP0 evidence classification informs AP1; AP1 establishes the failure contract before AP4 presentation; AP2's guarded proof and AP3's Git/source eligibility precede AP4's causal classifications; AP4 and AP5 converge before AP6. AP2/AP3 may be read concurrently, but all mutations and the complete diff are integrated by one coordinator on `release/v0.6.0`. AP0 unavailable AWB data does **not** authorize guessing its diagnosis or blocking independent generic implementation verification; A14 remains a separate unclosed UAT condition.

**Prospective source scope (exact):** `src/daemon/approval-authority.ts`, `src/daemon/proposal-publication.ts`, `src/daemon/coordinator.ts`, `src/daemon/server.ts`, `ui/src/WorkItemWorkspace.tsx`, `ui/src/useWorkItemObservation.ts`, `ui/src/SignoffReview.tsx`, `ui/src/documentation-git.tsx`, `ui/src/ActivityWorkspace.tsx`, `src/core/stage-admission.ts`, plus the six new files in §6.2. The latter five sources are **conditional consumers**: change only if an actual AP2–AP5 proof requires it. `src/core/contracts.ts`, the source/Run schema, storage, WorkItem lifecycle and Git-publication engine are **explicitly unchanged**; the P6 codes fit the current stable error envelope. No extra implementation path is pre-authorized by the old §5 block.

### 6.2 Prospective independently targeted verification

These are **planned**, not existing manifest gate IDs or completed tests. Do not bind them into a new signed task until the exact literal selector has been registered, its independently expected behavior demonstrated feasible within AGENTS.md limits, and every criterion's proof target checked. Existing `R3-RP-*` tests retain the previous repair proof and do not substitute for any of these missing cases.

| Proposed gate → exact new file / anchored test name | Nonduplicative behavior (DESIGN §7.6) |
|---|---|
| `approval-publication` → `tests/approval-publication-recovery.test.ts` / `^AP-PUBLICATION$` | A01–A03: original R3 accepted proposal and crash recovery, pending vs *proved* held base/mode/postimage, exact external restoration and no new writer/decision. |
| `approval-git` → `tests/approval-git-prerequisite.test.ts` / `^AP-GIT$` | A04–A06: uncommitted WorkItem documentation, supported scoped commit and distinct blocker, non-WorkItem material never committed by this action. |
| `approval-package-proof` → `tests/approval-package-proof.test.ts` / `^AP-PACKAGE-PROOF$` | A07–A08: stale/repaired upstream exact owner, changed source, invalid PLAN task/criterion/gate/reference and absence of false Approval/phase effects. |
| `approval-observation-ui` → `tests/approval-observation-ui.test.ts` / `^AP-OBSERVATION-UI$` | A09–A10, A13: temporary read failures, retained same-identity inspection, relevant/irrelevant Run histories, no stale placeholder sign-off or spurious current Approval. |
| `approval-return-ui` → `tests/approval-return-ui.test.ts` / `^AP-RETURN-UI$` | A11 and A13: valid human Return after recoverable/no-effect refusal, blocked Return while unsettled physical custody, unsigned historical Approval and preserved R3 material. |
| `approval-signoff-boundary` → `tests/approval-signoff-boundary.test.ts` / `^AP-SIGNOFF$` | A12–A13: exact current package/sign-off, late source/HEAD/hash drift, duplicate/lost response, no extra Approval/tasks and lawful EXECUTION membership. |

Each file must remain ≤150 lines with tests ≤25 lines/test and at most two small helpers, independently grounded on actual public boundaries; adjust case grouping only if literal independent assertions cannot fit, without adding a broad framework. Register each gate's `argv = ["bun","test","./tests/<file>","--test-name-pattern","^<exact-name>$"]` separately, with the existing allowed environment and a measured, bounded timeout. Verify registration and test existence **before** claiming P8 PASS. A14 is **native installation UAT** with evidence, not a synthetic gate nor a request to rewrite AWB data.

**Criterion trace:** GW-FR-212 owns package/refusal/recovery proofs from `approval-publication`, `approval-git`, `approval-package-proof`, `approval-observation-ui`, `approval-return-ui` and `approval-signoff-boundary`; GW-FR-222 owns the browser Review proof from `approval-observation-ui` and `approval-return-ui`; GW-FR-211 owns the lawful human Return from `approval-return-ui`. Existing GW-FR-204/207 and original V01–V08 have no new semantic implementation change. The prospective canonical `order-tasks` block contains **one new correction task only** and does not reactivate `R3-REPAIR-CLOSURE`. The complete candidate below is **non-executable JSON**, not a second `order-tasks` fence. It becomes the sole current task block only after registration and independent proof review of its exact new gates. Its `scope` includes contingent sources so an actual demonstrated defect can be corrected without scope expansion; `changeSurface` lists the expected initial production/test changes and must be reconciled against the final reviewed forecast before signing.

```json
{
  "version": 1,
  "tasks": [
    {
      "id": "APPROVAL-END-TO-END-CLOSURE",
      "objective": "Close existing R3-to-Approval prerequisite classification, recoverability, review and exact sign-off without new lifecycle, publisher or browser authority.",
      "dependsOn": [],
      "scope": [
        "src/daemon/approval-authority.ts",
        "src/daemon/proposal-publication.ts",
        "src/daemon/coordinator.ts",
        "src/daemon/server.ts",
        "src/core/stage-admission.ts",
        "ui/src/WorkItemWorkspace.tsx",
        "ui/src/useWorkItemObservation.ts",
        "ui/src/SignoffReview.tsx",
        "ui/src/documentation-git.tsx",
        "ui/src/ActivityWorkspace.tsx",
        "tests/approval-publication-recovery.test.ts",
        "tests/approval-git-prerequisite.test.ts",
        "tests/approval-package-proof.test.ts",
        "tests/approval-observation-ui.test.ts",
        "tests/approval-return-ui.test.ts",
        "tests/approval-signoff-boundary.test.ts"
      ],
      "exclusions": [],
      "acceptanceRefs": [
        "GW-FR-211-READINESS-RETURN-CONTINUITY",
        "GW-FR-212-APPROVAL-PURITY-AND-CURRENTNESS",
        "GW-FR-222-APPROVAL-REVIEW-HIERARCHY"
      ],
      "changeSurface": [
        "src/daemon/approval-authority.ts",
        "ui/src/WorkItemWorkspace.tsx",
        "ui/src/useWorkItemObservation.ts",
        "ui/src/SignoffReview.tsx",
        "tests/approval-publication-recovery.test.ts",
        "tests/approval-git-prerequisite.test.ts",
        "tests/approval-package-proof.test.ts",
        "tests/approval-observation-ui.test.ts",
        "tests/approval-return-ui.test.ts",
        "tests/approval-signoff-boundary.test.ts"
      ],
      "gateIds": [
        "dependency-lock",
        "typecheck",
        "build",
        "approval-publication",
        "approval-git",
        "approval-package-proof",
        "approval-observation-ui",
        "approval-return-ui",
        "approval-signoff-boundary"
      ],
      "criterionProofs": [
        {
          "acceptanceRef": "GW-FR-211-READINESS-RETURN-CONTINUITY",
          "targets": [
            { "kind": "GATE", "id": "approval-publication" },
            { "kind": "GATE", "id": "approval-return-ui" }
          ]
        },
        {
          "acceptanceRef": "GW-FR-212-APPROVAL-PURITY-AND-CURRENTNESS",
          "targets": [
            { "kind": "GATE", "id": "approval-publication" },
            { "kind": "GATE", "id": "approval-git" },
            { "kind": "GATE", "id": "approval-package-proof" },
            { "kind": "GATE", "id": "approval-observation-ui" },
            { "kind": "GATE", "id": "approval-return-ui" },
            { "kind": "GATE", "id": "approval-signoff-boundary" }
          ]
        },
        {
          "acceptanceRef": "GW-FR-222-APPROVAL-REVIEW-HIERARCHY",
          "targets": [
            { "kind": "GATE", "id": "approval-git" },
            { "kind": "GATE", "id": "approval-observation-ui" },
            { "kind": "GATE", "id": "approval-return-ui" }
          ]
        }
      ],
      "authorityRefs": [
        "GW-DOC-WORK-LIFECYCLE",
        "GW-DOC-WORKBENCH-UX",
        "GW-DOC-TECHNICAL-ARCHITECTURE",
        "GW-DOC-CANONICAL-CONTRACTS",
        "GW-DOC-LIFECYCLE-CONTEXT",
        "GW-DOC-MINIMUM-CHANGE",
        "GW-DOC-VALIDATION-STANDARD"
      ],
      "concernIds": ["core", "daemon", "ui", "verification"]
    }
  ]
}
```

The candidate's planned gates and file forecasts are not evidence of test existence or execution; they must be registered, audited for literal-oracle sufficiency and made current before transforming this JSON into the sole `order-tasks` block. No test creation or editing is authorized by this plan text.

### 6.3 Completion and negative-path closure

Approval is complete only when every row A0–A8 has an actual canonical producer, a single effect owner, safe observation/denial and a correct operator action or exact manual prerequisite. A01–A13 require targeted independent proof including no-effect paths, restart/retry, temporal package identity, changed source/Git/PLAN, Return and post-sign-off task membership. A14 remains independently tracked for the real Pontivus AWB installation. Preserve earlier valid repairs and signed downstream execution. Reproduce the original “Approval package unavailable” incident by its actual code and material evidence; a generic fixture and a successful build do not prove that incident closed.

**Milestone:** stage corrected P3/P6/DESIGN/PLAN documents first and independently review the end-to-end architecture and criterion bindings. Before executing AP1–AP6, register the six new manifest verification entries, create the single current §6 `order-tasks` block with its complete criterion bindings, independently review it and establish current user permission for any proposed test files. §5 is historical JSON and must not be reactivated. Run the new gates and the minimum materially affected earlier case(s), not all previous gates by default. Do not claim DESIGN, P7, R3 or UAT approval solely because the documents were committed.
