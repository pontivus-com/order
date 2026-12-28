<!-- Order template: defect-plan-v2; authority: GW-DOC-LIFECYCLE-CONTEXT-V2, GW-DOC-CANONICAL-CONTRACTS-V2, GW-DOC-SPECIFICATION-STANDARD-V2 -->
# Implementation plan — R3 Readiness repair and Approval closure

**Implementation baseline.** The operator explicitly authorized implementation outside native sign-off, including the eight named repair cases and nine individual test runs in §3. Commit `89ef1cea` implements the task on `release/v0.6.0`. The [readiness assessment](readiness-review.md) records the evidence and its limits. This plan grants no further execution or test-edit permission.

**Authority:** solution-design.md is the WorkItem DESIGN; requirements.md its functional dispositions; GW-DOC-CANONICAL-CONTRACTS §§6, 11–12, 18 and 34.5 own exact P6 behavior. §5 preserves the completed R3-repair task and its individual gate provenance; §6 is the separate, **unsigned and not-yet-executed**, Approval simplification plan that replaces the prior AP0–AP6 implementation forecast and six preallocated test files. Historical §5 JSON is not an executable `order-tasks` block. The current PLAN deliberately contains no `order-tasks` fence: it cannot be signed until the minimum remaining proof targets, registered gates and one current scoped task are independently reviewed under native governance. This documentation change grants no production, test, manifest or campaign implementation permission, and does not replace the main 0.6.0 campaign WorkItem.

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

## 6. Approval simplification — minimum sufficient prospective correction

**Status:** Documentation-only solution and P7 forecast, not current signing or implementation admission. DESIGN §7 owns this WorkItem's end-to-end integration decision under the canonical P3/P4/P6 owners. Preserve completed S0–S7 R3 repair and historical §1–5 implementation/gates; do not reactivate that task. The prospective correction is **one** bounded task, APPROVAL-SIMPLIFICATION, whose internal checkpoints are not new signed tasks. No second workflow, state machine, publication/Git/sign-off engine or broad browser rewrite is authorized.

### 6.1 F01–F06 correction ledger — no additional architecture

| Audit finding | Existing evidence and precise correction | Forbidden expansion / completion condition |
|---|---|---|
| **F01 — pending versus conflict** | At the exact original accepted R3 proposal, distinguish first-intent admission, recorded intent with recoverable missing/prefix/complete staging, postimage awaiting ADOPTED, proved incompatible required base/mode/ownership/evidence, and unavailable/racing observation as DESIGN §7.3/P6 §34.5 now require. | Absent optional staging/evidence is not automatically irrecoverable; never create another intent, state, retry loop or rollback. |
| **F02 / AR-01 — source and package error producers** | `computeSignoffPackage` (approval-authority.ts:1188–1345), committed-closure/criterion/task owners (1011–1167, 563–646, 1370–1461) follow DESIGN §7.2's exact failure map. Valid source `UPDATED` remains existing source-reconciliation `CURRENT_STATE_CONFLICT`/409 (plain `TypeError` plus independent source observation); actual source-boundary diagnostics retain `WORK_ITEM_SOURCE_CONFLICT`. Impossible persisted receipt/ArtifactRef/dependency invariants throw internal `Error` at the existing daemon owner to reach existing `INTERNAL_ERROR`/500. Examine all required changed paths before document-only advice. | No new source diagnostic, TypeError catch-all, classifier rewrite, duplicate validator or fabricated missing-Git/infrastructure conclusion. |
| **F03 — duplicate browser orchestration** | WorkItemWorkspace.tsx:431–439/731–738/826–836/942–1017/2571–2640 and SignoffReview.tsx:293–326/501–518 receive the precise DESIGN §7.4 retain/narrow/delete decisions, including removal of both direct `runEventProofReady` and indirect general `workflowMutationsDisabled` sign-off dependence. | Do not delete controlling-effect/Return/history proofs, accept stale placeholders, create an A0–A8 selector or fragment the Workbench without a distinct present responsibility. |
| **F04 — effect-free publication observation** | Current file-write.ts:233–323/367–435 uses sync, cleanup and physical write within its inspection/settlement functions. Extract only the existing stat/open/read/hash/mode/inode/link/custody check for package GET, sharing the same predicates with the guarded writer; patch-scratch preview in proposal-patch.ts must not run during GET. | Neither GET nor new helper may fsync, write, rename, unlink, call writer, create intent, or turn a volatile observation into durable authority. |
| **F05 / AR-02 — Return proof** | Preserve stage-admission.ts:950–1023/1190–1203 and daemon stage-settlement.ts:716–779. **Correct both** WorkItemWorkspace.tsx `returnDisabled`/reached-proof and `ui/src/ActivityWorkspace.tsx:StageDecisionRegion.canReturn` (250–263): remove unconditional global `CONVERGING` denial while retaining the actual mutation-conflict, current receipt, linked Run, reached destination and drained-effect predicates. | Never grant Return from retained rail state, stage ordinal or absent controlling facts; do not bypass genuine mutation conflict or add a new Return command. |
| **F06 / AR-04 — verification and P7 signing** | Keep one `APPROVAL-SIMPLIFICATION` task; complete its purpose, source scope, existing authorities/concerns, preservation gates and exact acceptance-to-evidence mapping in §6.5. Existing individual R3 gates prove only their literal historical cases; identify uncovered new oracles before new test authorization/manifest registration and signed P7 criterion proof. | No invented assertion coverage, unregistered gate, six preallocated tests, unsigned `order-tasks` fence or UAT claim. |

The original S0–S7 R3 repair and historical §§1–5 are immutable implementation provenance, not tasks to re-execute. The following steps are serial internal checkpoints of **one prospective, unsigned task**, not additional workflow states or separately signed implementation tasks.

### 6.2 Exact implementation checkpoints, boundaries and negative proof

| Step | Existing owner and concrete source transition | Exit/STOP proof |
|---|---|---|
| **AP1 — original physical observation (F01/F04)** | `src/daemon/proposal-publication.ts` consumes the actual current R3 acceptance, proposal and optional original intent. `src/shell/file-write.ts` supplies a read-only reuse of existing target/staging custody predicates, with `src/shell/proposal-patch.ts` touched only if current immutable postimage proof requires a safe shared observation. Classify first-intent, recoverable base/new-target, exact postimage, incompatible mode/foreign staging and unavailable/racing evidence; retain original `reconcilePendingArtifactProposals` guarded effects. | No filesystem/Git-scratch/SQL effect from GET; no false conflict for absent staging or missing pre-intent, no false pending for incompatible custody; original publisher alone settles once after restart/restoration. **STOP** if proof needs new state, mutating observer, duplicate predicate or different writer. |
| **AP2 — package/source/internal failure allocation (F02/AR-01)** | In existing `src/daemon/approval-authority.ts`, apply DESIGN §7.2's source, publication, material, PLAN/criterion, corruption and hash-identity classifications. Preserve `src/daemon/work-item-source.ts:revalidateWorkItemSource` existing plain `TypeError` `CURRENT_STATE_CONFLICT` for valid `UPDATED`; the existing source observation admits its actual reconciliation. Change only proved impossible persisted-relation failures from generic `TypeError` to internal `Error` at their existing daemon producer, so `src/daemon/server.ts` already returns safe 500. Keep typed source-boundary and `staleAuthorityFailure` paths; inspect all relevant mismatch paths through existing Git status. | Typed 409 for proven prerequisites, valid `UPDATED` 409 without synthetic diagnostic, actual source boundary with sourceDiagnostic, impossible stored relation 500, true I/O separate from absent Git tree entry, invalid human PLAN distinct from corrupt closure, no GET effects or new transport. **STOP** on ambiguous producer, never parse TypeError prose. |
| **AP3 — current package and Review (F03)** | `ui/src/WorkItemWorkspace.tsx` eliminates the direct every-Run sign-off gate, removes the indirect `workflowMutationsDisabled`/generic-current-attention sign-off gate, and retains actual source/Save/adoption/competing-mutation fences in one action-specific decision. `ui/src/useWorkItemObservation.ts` keeps hash-keyed matching non-placeholder closure and retained inspection; `ui/src/SignoffReview.tsx` retains task/scope/document/approver/history rendering and adjacent sign-off, consuming typed prerequisite copy instead of automatic-retry boilerplate. | Current successful package+closure and author input can sign despite **unrelated** Run/QA outage; missing controlling proof/dirty local source/pending publication blocks; changed hash/placeholder cannot sign; no second attention hierarchy or duplicate package validity computation. |
| **AP4 — exact Git and independent human Return (F05/AR-02)** | Reuse existing `documentationGitStatus`, reviewed `documentation-commit`, source/authority reconciliation and refresh. **Required** change at `ui/src/WorkItemWorkspace.tsx` parent `returnDisabled`/reached-history and `ui/src/ActivityWorkspace.tsx:StageDecisionRegion.canReturn`: exclude unrelated `transportConverging`/`currentAttention === "CONVERGING"`, retain true `mutationConflict`, exact current-stage/sequence/Run/linked-receipt/effect-drain proof through existing core/daemon admission. | R3 → reached R1/R2/DESIGN/PLAN or Approval → reached R1/R2/DESIGN/PLAN/R3 works on package refusal; unresolved Save/publication, missing controlling history, real concurrency or unproved reach refuses; unsigned history persists. Git remains one existing toolbar action, never for mixed/out-of-scope material. |
| **AP5 — exact sign-off result (AR-03; transaction unchanged)** | Retain `signOffWorkItemUnlocked` and original guarded SQLite transaction. **Required** `ui/src/SignoffReview.tsx:onError` correction (323–327): capture submitted WorkItem/packageHash/approvedBy and preexisting Approval IDs when available; on ambiguous/lost result reobserve immutable Approvals, WorkItem phase and task membership. A newly proved matching Approval absent before with matching tasks proves settlement; incomplete/ambiguous proof stays unproved and retains the submission/approver. Never pass `currentApproval` (pre-sign-off eligibility boolean) as the shared mutation reporter's `settled` value. | Exact successful response or independently proved unique readback only; no duplicate Approval/tasks, source-settlement misreporting, blind command replay, erased approver, invented request ID, transaction rewrite or new API. Late source/HEAD/hash drift remains refused. |
| **AP6 — integration and independent proof (F06)** | Review complete diff against DESIGN §7.6; verify existing exact-case assertions and actual missing negative-to-recovery oracles from §6.4 under separate test permission, run admissible focused mechanical/individual gates, then independent P3/P4/P6/F-Pyramid/semantic ownership audit. Attribute affected AWB installation separately. | Real evidence against B10–B12/A01–A14 and no architectural debt added; no test-creation permission implied by this PLAN, omnibus regression, unregistered selector, invented UAT PASS or fabricated native Approval. |

**Dependency order:** AP1 physical read semantics precede AP2 publication-specific typed errors; AP2 precedes AP3 operator rendering; AP4 proves independently admitted corrective actions/Return; AP5 checks original sign-off boundary without presuming it defective; AP6 independently judges the exact integrated behavior. Read-only inspections may be performed in parallel, but implementation produces one audited coherent candidate. An uncovered new semantic owner, endpoint, persistent concept, external dependency or unrelated file is a **STOP → return to its governing DESIGN/P7 owner**, not permission to expand this task.

### 6.3 Minimum source forecast, deletion and preservation

**Required existing owners:** `src/daemon/approval-authority.ts` (typed predicates and internal integrity classification), `src/daemon/proposal-publication.ts` (original publication proof), `src/shell/file-write.ts` (shared read-only custody predicates), `ui/src/WorkItemWorkspace.tsx` (Approval and Return admission), `ui/src/ActivityWorkspace.tsx` (StageDecisionRegion Return convergence), `ui/src/SignoffReview.tsx` (exact sign-off result readback). **Conditional consumers only on an additional demonstrated defect:** `src/shell/proposal-patch.ts`, `ui/src/useWorkItemObservation.ts`, `src/core/stage-admission.ts`, `src/core/workflow-observation.ts`, `ui/src/documentation-git.tsx`, `src/daemon/work-item-documentation.ts`, `src/daemon/work-item-source.ts`, `src/daemon/server.ts`, `ui/src/http.ts`, `src/daemon/coordinator.ts`. `ui/src/useWorkItemCommands.ts` already requires true canonical settlement for `settled`; preserve that contract rather than editing its reporter. Each scope/`changeSurface` field must reflect the actual approved required/conditional paths before signing.

**Delete/narrow only:** duplicate browser package-validity and A0–A8-like decision logic, all-historical-Run and general workflow/QA sign-off fences without a causal dependency, semantic-error-as-automatic-retry copy, and any parallel physical custody predicate created during extraction. **Retain:** current receipt/owner identity, valid Return history and linked predecessors, source/Save/adoption conflict fences, exact package+closure/hash, unchanged queried-history inspection, original publisher and postimage/repair evidence, single Git action, independent human Return, guarded sign-off, immutable Approval/tasks, EXECUTION/QA/Complete and the historical §§1–5 proof. No new WorkStage/WorkStatus, table, DTO/schema, transport, UI state owner, second publisher, Git operation, scheduler, migration, compatibility path or speculative code clean-up.

A minimal same-layer physical split is permitted only under GW-DOC-TECHNICAL-ARCHITECTURE when the original responsibility/effect boundary requires it, without introducing another semantic owner or behavior. Every modified function has one AP1–AP5 causal justification, a named negative behavior and the retained original invariants; a line-count or module-count budget is not a substitute for cohesion.

### 6.4 Existing verification, exact gaps and criterion preparation (F06)

The current manifest registers `dependency-lock`, `typecheck`, `build` and individual `r3-rp-*` selectors. These are **existing test identities**, not evidence of a new successful run or coverage of any unimplemented §7 correction. Existing literal assertions at the audited baseline establish the following limited coverage:

| Acceptance obligation | Existing exact case (registered where stated) | Unproved current correction — minimum independent oracle |
|---|---|---|
| A01–A03 / B10 publication | `r3-rp-settlement`, `r3-rp-recovery`, `r3-rp-approval` (stage-publication-recovery.test.ts, workflow-r3-signoff-return.test.ts) | Distinguish first intent, absent/new-file base, missing/prefix/complete staging, exact postimage, foreign/mode conflict and read outage on GET; assert no GET effects and original restart recovery exactly once. |
| A04–A06 / B10–B11 Git | `R3-RP-APPROVAL-UI` (workflow-r3-repair-review.test.ts) commits directly through daemon; `WF-J01` (workflow-browser-journey.test.ts) commits through HTTP, not the real UI toolbar. | Exact 409 and human-guided eligible **browser toolbar** review/commit, status blockers and full mixed/other-material differences; no automatic or outside-scope commit; successful current reobservation. |
| A07–A08 / B10 package | `r3-rp-approval` and existing PLAN task/criterion validators; not evidence of five new codes. | Prove source `UPDATED` stays specific `CURRENT_STATE_CONFLICT`/409 with independently admitted source reconciliation; actual sourceBoundary diagnostic stays `WORK_ITEM_SOURCE_CONFLICT`; persisted invariant is `INTERNAL_ERROR`/500; each typed pending/conflict/document-only/mixed/invalid-input path and no Approval effect. |
| A09–A10 / B10–B11 current observation | `R3-RP-APPROVAL-UI` and `WORKBENCH-REFRESH` (workflow-browser-journey.test.ts), limited to their literal assertions. | Current exact package+closure signs despite unrelated history/QA failed refresh; missing controlling effect/history still fails closed; placeholder/old hash/indirect generic disable cannot authorize or suppress incorrectly. |
| A11 / GW-FR-211 Return | `WF-J07 R3 and signoff Return controls use the current owner`, `R3-RP-REVIEW`, `WF-J03 browser Return retains chat and exact documents` (workflow-r3-signoff-return.test.ts and workflow-browser-journey.test.ts). | Browser Return through `StageDecisionRegion.canReturn` remains available despite unrelated `CONVERGING`/historical query; true mutation conflict, source/Save/publication effects or missing controlling Run/linked/receipt/reach refuses; unsigned history retained. |
| A12–A13 / B11 and GW-FR-222 sign-off/history | `R3-RP-APPROVAL-UI`, `r3-rp-approval`, `WF-J01` through EXECUTION/COMPLETE. | Network-lost response readback of uniquely new immutable Approval and tasks versus ambiguous/unproved outcome; preserve approver/submission without blind retry or `settled=true` from eligibility. Also late HEAD/source/hash drift, signed/unsigned historical selection, no duplicate Approval/tasks. |
| A14 / B12 actual installation | No captured affected-installation package/error/root evidence. | Record the real AWB WorkItem GET status/code, original decision/Run events, source/Git/HEAD/bytes, actual cause and observed recovery; fixture results do not establish this. |

**Criterion ownership and sufficiency for the one future task:** `GW-FR-211-READINESS-RETURN-CONTINUITY` requires A11 (exact human Return and continuity); `GW-FR-212-APPROVAL-PURITY-AND-CURRENTNESS` requires A01–A13, **including** A13's signed/unsigned history and no current authorization from old material; `GW-FR-222-APPROVAL-REVIEW-HIERARCHY` requires A04/A09/A10/A11/A12/A13, **including** A12's exact adjacent sign-off. Each has exactly one future `criterionProofs` binding to the actually adequate, individually registered gate targets, under P6 signed-criterion sufficiency, not to a filename or unimplemented scenario. A14 is independent installation UAT, not a synthetic gate. Existing manifest gates remain unchanged; some new source/error/interaction behaviors lack literal case proof. AGENTS.md §Engineering and targeted testing permits no test create/edit without a **current prompt naming each exact file and target behavior**. This request identifies no such test file; it does not authorize a manifest change or verification campaign. Therefore an executable P7 task cannot yet honestly bind adequate gates, although its scope/authorities are resolved below.

### 6.5 Single-task signing preparation, audit and completion

**Task identity and signable scope forecast (one task, no predecessor):** `APPROVAL-SIMPLIFICATION`; objective: remove redundant R3→Approval browser admission, classify original publication/commit/package prerequisites at canonical owners, preserve independent Return and exact human sign-off. `dependsOn = []`. The **required initial `scope` and `changeSurface`** are `src/daemon/approval-authority.ts`, `src/daemon/proposal-publication.ts`, `src/shell/file-write.ts`, `ui/src/WorkItemWorkspace.tsx`, `ui/src/ActivityWorkspace.tsx`, `ui/src/SignoffReview.tsx`. Additional conditional existing consumers are exhaustively enumerated in §6.3, and may be added to the final `scope`/`changeSurface` **only when AP1–AP5 evidence establishes the need before signing**. Every permitted test path, if separately authorized, must also enter the final scope and gate registry before signing. `exclusions = []`; do not use `src/**`, `ui/**` or `tests/**` wildcard scope to compensate for an unknown change.

| P7 field | Exact preparation or retained admission boundary |
|---|---|
| `acceptanceRefs` | `GW-FR-211-READINESS-RETURN-CONTINUITY`, `GW-FR-212-APPROVAL-PURITY-AND-CURRENTNESS`, `GW-FR-222-APPROVAL-REVIEW-HIERARCHY`; apply the complete A11/A01–A13/A04+A09–A13 proof ownership in §6.4. |
| `authorityRefs` | `GW-DOC-WORK-LIFECYCLE`, `GW-DOC-WORKBENCH-UX`, `GW-DOC-TECHNICAL-ARCHITECTURE`, `GW-DOC-CANONICAL-CONTRACTS`, `GW-DOC-LIFECYCLE-CONTEXT`, `GW-DOC-MINIMUM-CHANGE`, `GW-DOC-VALIDATION-STANDARD`; all already resolve under root `pontivus-order.toml [refs]`. |
| `concernIds` | Existing registered `daemon`, `shell`, `ui`, `verification`; `core` only if a proved direct pure-domain correction enters actual scope. Shell is a previously registered manifest concern required by the existing physical effect boundary; the task uses that existing concern without rewriting the WorkItem's originating source or creating a new one. |
| Existing `gateIds` for preservation | `dependency-lock`, `typecheck`, `build`, `r3-rp-recovery`, `r3-rp-approval`, `r3-rp-review`, `r3-rp-approval-ui` (plus any existing individual gates proved relevant by literal review); these names are already registered, not newly sufficient for AR-01–AR-03. |
| Missing `gateIds` / `criterionProofs` | The §6.4 uncovered publication, exact HTTP, browser Return and lost sign-off result oracles must first have actual permitted test files, independently assessed literal selectors and manifest registrations. Each acceptanceRef then receives exactly one nonempty `criterionProofs` entry referring only to actual signed gate IDs and sufficient independent assertions. Do not populate invented IDs, rely on mechanical build as behavioral proof or bind an unrelated old gate. |
| `operationIds` | No new runtime-operation semantics are introduced; use only applicable existing P6 task grammar. Do not invent an operation registry, adapter or execution mode to support this correction. |

**Signing-preparation disposition:** the task identity, existing production owners, initial scope, exclusions, three criterion meanings, existing governance references and known preservation gates are **resolved**. Missing behavioral test authorization/implementation and independently adequate gate/criterion bindings are **not resolved**: AGENTS.md forbids creating the required literal tests under the present request because it does not name their exact file and target behavior, and changing the manifest would exceed this three-document correction. Accordingly **the PLAN intentionally retains zero executable `order-tasks` fences**. This is a real signing blocker, not an open design decision to delegate to an implementation worker. The task must not become executable or be declared ready from the existing gate names alone.

1. **Documentation and independent design review:** compare P6 §34.5, DESIGN §7.2–7.7 and this PLAN §6 against F01–F06 and AR-01–AR-03, including source `UPDATED` 409 versus internal invariant 500, `ActivityWorkspace.StageDecisionRegion.canReturn`, `SignoffReview.onError`, physical GET purity, historical provenance and all no-effect cases. The diff may change only these three documents.
2. **Native task admission, separate future authorization:** a current instruction must name each proposed test file and exact target behavior, after which only the minimum missing literal-oracle tests may be authored; register and audit those individual gates, and reconcile the exact scope/`changeSurface`, concern applicability, authority/criterion bindings and one `order-tasks` block. Test *existence and proof sufficiency*, not passing against the unmodified defective production code, are the P7 signing preparation conditions. The completed historical `R3-REPAIR-CLOSURE` JSON is never executable again. Native human Readiness/Approval remains distinct from this document.
3. **Implementation and verification, only after signed admission:** preserve the original publisher/Git/sign-off/QA owners; audit actual deletion/change surface against AP1–AP5; run permitted individual tests and existing mechanical checks; require independent semantic and FCIS/DRY/SoC review before completion. Do not mark unexecuted tests as passed.
4. **Installation-specific UAT:** independently attribute the Pontivus AWB WorkItem failure through exact HTTP/Run/Git/material evidence and observe its resolved operator journey. A fixture does not close A14/B12.

**Task completion:** full B10–B12/A01–A14 evidence with no extra lifecycle state, semantic owner, error carrier, publication writer, Git mechanism, UI workflow policy or execution engine. This document is the coherent P7 design forecast and signing-preparation record; it authorizes no production/test/manifest changes or native execution.
