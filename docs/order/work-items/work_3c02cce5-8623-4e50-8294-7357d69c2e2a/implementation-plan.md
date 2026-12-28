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

## 6. Approval simplification

### 6.1 Prospective task and authority

**APPROVAL-SIMPLIFICATION** is one unsigned task with no predecessor. Remove redundant decisions and repeated work from the R3 acceptance through signed Execution path while preserving every applicable [R2](requirements.md) obligation. [DESIGN §7](solution-design.md) owns the engineering decisions. [Research R12–R19](research.md) identifies the source evidence at `95a5f3eb6a6c0483863f6465447b914730eb4127`. Keep §§1–5 and the completed R3-REPAIR-CLOSURE task as history. Do not execute that task again.

### 6.2 Ordered implementation and deletion checkpoints

AP1–AP8 are internal steps of the same task. At each boundary review the actual diff, affected callers and compiler-resolved dependencies against DESIGN §§7.2 and 7.8 before taking the dependent step. Apply the existing typecheck and permitted focused verification under AGENTS.md. Stop on lost safeguards, duplicated authority, new effect boundaries or an unapproved scope change. Preserve all independent final verification obligations.

| Step and evidence | Existing owners and required change | Check before proceeding |
|---|---|---|
| AP1 · R12 · DESIGN §7.3 | In `src/shell/proposal-patch.ts` and `src/shell/file-write.ts` share base, target and staging observations with the writer. In `src/daemon/proposal-publication.ts` replace `proposalCurrentDrift` prose tests with proved causes and share the first-admission predicates. Retain original consent, intent, guarded settlement and coordinator recovery. | A01–A03. Trace both GET call paths to exclude scratch preview, synchronization, cleanup, publication and SQL mutation. Recheck original recovery independently. |
| AP2 · R13–R15 · DESIGN §7.4 | In `src/daemon/authority.ts` preserve read failure and validate selected receipt relationships before nullable fallback, including repaired owners. In `src/core/execution.ts` distinguish impossible mapping from task defects at `assertCriterionVerificationSufficiency`. In `src/shell/repository.ts` distinguish unexpected Git execution failure at its source for package reads. Preserve known operation errors and audit other callers of shared predicates. | A07–A08. Check PLAN admission in `stage-settlement.ts`, V0 in `validation.ts`, authoring, signed freshness and public resource lookup for unchanged legitimate behavior. No daemon copy of core correspondence checks. |
| AP3 · R12–R15 · DESIGN §§7.3–7.4 | In `src/daemon/approval-authority.ts` integrate AP1–AP2 before stale inference. Resolve internal event/artifact relationships in their owning context. Replace catch-as-absence and first-mismatch exits with complete qualified differences. Reuse immutable bytes across `computeSignoffPackage`, `rematerializeCommittedApprovalClosure` and PLAN parsing. Map proven task input locally. Return ID-ordered membership from `observeSignoffPackageArtifacts`. | A04–A10. Compare package and closure GET, stale reconciliation and sign-off. Preserve semantic hash projection, separate source and Order origins, actual 404s, same-identity proof and graph rollback. |
| AP4 · R16 · DESIGN §7.5 | In `src/shell/documentation-git.ts` verify deleted and written paths using positive tree evidence. In `src/daemon/work-item-documentation.ts` replace prefix matching in `commitAndSettleDocumentation` and distinguish proved postcondition failure from inconclusive settlement. In `ui/src/WorkItemWorkspace.tsx` refresh the existing Git key on adoption and remove the toolbar's indirect every-Run veto. | A04–A06. Follow the actual toolbar through frozen consent and readback. Preserve blockers, dirty edits, physical custody, active Run exclusion and unrelated index contents. No automatic commit or reset. |
| AP5 · R17 · DESIGN §7.6 | In `ui/src/WorkItemWorkspace.tsx` narrow `packageConfirmed`, remove the indirect `workflowMutationsDisabled` veto and stop using `pendingR3Publication` to hide data or override a typed refusal. Retain the polling and material refresh needed by terminal publication. Separate prospective closure proof from historical list errors. In `ui/src/SignoffReview.tsx` use the same current selection and local safety decision for verdict, button and dispatch. | A09–A10. Check unrelated outage, missing causal proof, changed key, same-key recovery, obsolete response and persistent prerequisite guidance. Keep historical queries for their actual consumers. |
| AP6 · R18 · DESIGN §7.6 | In `src/core/stage-admission.ts` remove the double publication check on the Return branch while retaining direct Return admission. In `src/daemon/stage-settlement.ts` supply the retained signed causes to reached-stage proof. In `ui/src/WorkItemWorkspace.tsx` and `ui/src/ActivityWorkspace.tsx` share current decision input where identical, remove the epoch-blind fallback and unconditional Run requirement, narrow history and source gating and remove the generic convergence veto from parent and `StageDecisionRegion.canReturn`. Separate false admission from exceptions without message comparisons. | A11. Verify both render and dispatch against the same owner. Preserve exact command fences, linked history, actual mutation conflict and effect drainage, including the final daemon recheck. |
| AP7 · R19 · DESIGN §§7.6–7.7 | In `ui/src/useWorkItemObservation.ts` consume the applicable decision history before default historical selection. Pass the exact selection through `WorkItemWorkspace.tsx`. In `SignoffReview.tsx` replace `settled = currentApproval` with submit-time identity and exact post-error readback. Preserve the reporter contract in `useWorkItemCommands.ts` and existing daemon transaction. | A12–A13. Inspect signed then unsigned history, supersession, explicit selection, late drift, lost result and repeat click through signed task admission. |
| AP8 · B10–B12 · DESIGN §§7.8–7.9 | Review the integrated diff against each deletion and retained consumer. Remove redundant branches and reconcile actual scope. Apply GW-DOC-MINIMUM-CHANGE §§6–10 and independent FCIS, DRY, ownership and behavioral review. | Record actual individual results and limitations. Keep A14 separate. No line-count target, new architecture sensor or omnibus test job. |

### 6.3 Minimum change forecast

The explicit production paths in AP1–AP7 form the forecast for both `scope` and `changeSurface`. Only paths assigned edits qualify. For AP6 pass the existing decision input directly to the matching Return region. Check the embedded activity consumers in `ui/src/ReadinessWorkspace.tsx` and `ui/src/PreSignoffStageWorkspace.tsx` before signing. Include either path only if the identical current input must cross that component. Do not substitute current input for a different inspected Run. For AP7 preserve access to older signed selections through the no-current-package branch of `SignoffReview.tsx`.

References to consumers being checked do not grant edits. Use the existing `ui/src/documentation-git.tsx` projection, hash-keyed queries, source inspection, HTTP transport, coordinator, signed execution and QA unchanged unless evidence requires a revised forecast before signing. Include any separately authorized test paths explicitly. Keep `dependsOn = []` and `exclusions = []`, with no wildcard expansion.

Use the registered `core`, `shell`, `daemon`, `ui` and `verification` concerns for the corresponding final paths. The source WorkItem lists core, daemon, ui and verification. The shell change is required by R12/R16 and the existing manifest shell concern. Verify closure membership against the actual reviewed material before admission. Do not rewrite the original request. No new schema, state, configuration, migration, API, service or runtime dependency is forecast. Verification registration is separate signing preparation. Apply the existing S8/S9 same-layer variance rule if a physical split is indispensable.

### 6.4 Exact minimum behavioral proof selection

**Baseline qualification.** At commit `62532fca527feb063091be058f98c5d4be9d2a2c`, the manifest registers nine `r3-rp-*` case gates plus `dependency-lock`, `typecheck` and `build`. The existing `R3-RP-SETTLEMENT`/`R3-RP-RECOVERY` prove the *upstream repair* writer; `R3-RP-APPROVAL` proves one pending-409→recovery→signed-Execution/Complete journey and a repeat-sign-off refusal; `R3-RP-APPROVAL-UI` reaches the button but invokes documentation commit through the daemon; `WF-J01` posts an HTTP commit, not a reviewed browser toolbar; `WF-J07`, `WF-J03` and `WORKBENCH-REFRESH` cover ordinary Return/refresh but are not currently individual manifest selectors. None proves the new producer codes, no-effect GET, unrelated-poll admission, uncertain sign-off, signed-then-unsigned historical selection or the full Git postcondition contract. Do not edit or rerun historical gates without their exact current authorization.

Prior explicit authorization created the six test files and ten individually registered selectors. Exact GitHub Actions baseline evidence at `04638ab86d1ea48aa217c44149e9c67e269b1b0f` (Readiness Review, run `52237901600`) shows **four passes, five failure cases with potential or proven defects, and one invalid signed-history expectation**; the separate run `52237452853` confirms the publication diagnostic mismatch. Treat each result as a bounded oracle, not a complete B10–B11 certificate. The remaining changes are **test-definition qualification**, not new product scope; AGENTS.md requires a fresh request naming the exact test file and behavior before any further test edit (25 lines/test, 150 lines/file, two small helpers).

| Implemented file, exact test identity → registered gate | Actual literal oracle in this initial test-first batch | Required further proof before complete criterion sufficiency |
|---|---|---|
| `tests/approval-publication-observation.test.ts`: `AP-SIM-PUBLICATION-READ` → `approval-publication-read`; `AP-SIM-PUBLICATION-RECOVERY` → `approval-publication-recovery` | **Observed:** recovery PASS. Isolated pending GET returned 409/`CURRENT_STATE_CONFLICT` instead of P6 §34.5 `READINESS_PUBLICATION_PENDING`; the matrix test timed out on the second GET. The first GET mismatch is valid AP1–AP3 evidence. | Make both GETs independently bounded, preserve exact no-GET-effect readback, and cover first intent, new-file absence, recoverable staging versus positively incompatible custody and unavailable inspection. Do not classify a timed-out second GET as the same defect. |
| `tests/approval-documentation-git.test.ts`: `AP-SIM-GIT-TOOLBAR` → `approval-git-toolbar`; `AP-SIM-GIT-SETTLEMENT` → `approval-git-settlement` | **Observed:** stale HEAD/re-reviewed settlement PASS; browser Git action disabled. The toolbar test requests `/documentation-git-status` through Playwright API **before** direct `recoverInterruptedRuns` but never establishes that `useDocumentationGitProjection.statusQuery` observed the post-recovery Git status. The actual button is separately gated by `documentMutationsDisabled`, `dirty`, status availability/blockers and pending commit (`ui/src/documentation-git.tsx:155–170`). The failure does not identify which predicate was false. | First require a fresh browser-observed eligible WorkItem path/status, exact zero Git blockers, clean buffer and settled publication/Run/Save custody; distinguish that from unrelated staged files. Then prove the actual browser review dialog, exact consented paths, successful path-only commit and unchanged unrelated staging. If the button remains disabled despite these proven premises, attribute the exact parent/UI guard; never disable genuine blockers to make the case green. Retain the independent stale HEAD gate. |
| `tests/approval-prerequisite-errors.test.ts`: `AP-SIM-PREREQUISITES` → `approval-prerequisites` | **Observed PASS:** valid changed WorkItem source yields 409 `CURRENT_STATE_CONFLICT`, no false source diagnostic and no Approval/effect. | Separate exact public-boundary oracles for the remaining P6 §34.5 classifications: source/Save diagnostic, stale owner, document-only vs mixed Git, invalid reviewed PLAN/R3, known missing Git entry vs Git I/O, and impossible persisted correspondence/500. Preserve unchanged authority and no-effect refusals. |
| `tests/approval-current-review.test.ts`: `AP-SIM-PACKAGE-MEMBERSHIP` → `approval-package-membership`; `AP-SIM-CURRENT-REVIEW` → `approval-current-review` | **Observed failures:** prospective ArtifactRefs are not returned in ascending ID order (`approval-authority.ts:1442–1462` returns unsorted closure); unrelated `/approvals` failure becomes `artifactsError` in `WorkItemWorkspace.tsx:2624–2633`, causing false `Package artifact proof failed`. Both have source-level owners. | Retain unique exact closure/hash and unrelated-history survival, but prove actual controlling-closure loss still disables sign-off, no stale placeholder authorizes, and membership is id-sorted without changing semantic hash/material. |
| `tests/approval-return-continuity.test.ts`: `AP-SIM-RETURN` → `approval-return` | **Observed:** browser Return control absent after forced `/signoff-package` failure. The test confirms neither reached-stage/Run/decision evidence nor current selection after `page.reload`. Parent rendering requires a current selection, absence of an inconsistent current stage Run, `decisionsReady` and `reachedHistoryReady` (`WorkItemWorkspace.tsx:1918–1983`); the child separately requires canonical `stageReturnIsAdmitted` options and blocks `CONVERGING`/mutation conflict (`ActivityWorkspace.tsx:179–190,250–263`). A timeout alone proves none of these guards was wrongly applied. | First establish persisted AWAITING_SIGNOFF/current selection, exactly reached R3, current source/decision/Run-event history and no active Save, publication or mutation effect via public observations. Inject **only** unrelated package GET loss, then assert Return remains available, human reason and exact R3 receipt commit; separately test a genuinely missing controlling proof fails closed. Attribute any remaining absence to the specific parent or child guard without making package GET a Return prerequisite. |
| `tests/approval-signoff-result.test.ts`: `AP-SIM-SIGNOFF-RESULT` → `approval-signoff-result`; `AP-SIM-SIGNED-HISTORY` → `approval-signed-history` | **Observed:** lost-response unique Approval/task persistence PASS. **Invalid signed-history oracle:** the test expects `PLAN` immediately after `reconcileExecutionAuthority`, but `EXECUTION_RETURN` deliberately leaves **BLOCKED EXECUTION** (`src/core/lifecycle.ts:309–320`); only the separate human `HUMAN_SIGNED_RETURN` changes to PLAN. The observed EXECUTION stage cannot prove an A13 defect. | Replace that one historical expected-state premise with a two-stage public-boundary proof: reconciliation blocks signed Execution while immutable Approval remains; exact human Return then establishes PLAN/ACTIVE, retains signed history, and never reauthorizes a later unsigned episode. Separately test ambiguous lost-response readback and absence of blind replay. |

**Gate qualification.** Ten individually selected `[verification.*]` entries exist, but registration alone cannot supply P6 §40 `criterionProofs`. The known invalid `approval-signed-history` oracle must be corrected before it is bound; the other five failures require their qualified outcomes above, not retrospective PASS. Existing `r3-rp-approval`, `r3-rp-review`, `r3-rp-recovery`, `r3-rp-approval-ui` and mechanical selectors remain preservation gates with only their literal asserted scope. New red cases may be bound before a fix only when the required outcome is canonical and the case is executable at V3; P8 must ultimately turn them green. The audited GitHub runner needed an existing Vite build, Playwright Chromium and an SHA-256-verified OpenCode 2.4.4 binary at the *historical fixture's hard-coded* path; that temporary setup is not automatically available under native V3. `runRequiredGates` in `src/daemon/validation.ts:426–465` executes signed V3 gates **serially**; the ten baseline cases totaled approximately **334 seconds**, before mechanical/preservation gates. AGENTS.md's five-minute limit governs **routine agent verification**, not a separate universal V3 limit: P6 §14 admits each gate's own bounded `timeoutSeconds` (1–86400). Do not use routine-budget arithmetic to reject an otherwise admissible signed task, but qualify exact native V3 runtime, per-gate timeouts, environment and selected-gate cost. The new manifest `materialRefs` bind each gate's exact test file, four shared test helpers and `package.json`/`bun.lock` into the existing PLAN/R3 verification-material closure under P6 §14; no historical gate was changed. A fresh reviewed R3 closure is necessary after this manifest-authority change. The signed `gateIds` must order existing `dependency-lock` before dependent commands and `build` before any browser case consuming production `dist/` (the V3 owner executes gateIds in the signed order); the installed Playwright Chromium and the fixture's literal `/home/vagrant/.opencode/bin/opencode` CLI must also be proved at the **actual** V3 candidate workspace. No selected gate provisions those last two dependencies, and GitHub Actions runner preparation is not evidence of them in the native execution environment. Consequently the ten registered selectors cannot yet be asserted V3-available; do not add a parallel build/installation framework, silently skip tests, or mark failing pre-refactor cases as certified. No alternative runner, test-only production architecture, weakened oracle or omitted material proof is authorized. B12/A14 remains installation UAT.

### 6.5 Final P7 task contract, criterion bindings and admission

**One task:** `APPROVAL-SIMPLIFICATION`, `dependsOn=[]`, `exclusions=[]`, with the single bounded AP1–AP8 correction and no new runtime operation (`operationIds=[]` when the §40 carrier is instantiated). The **15 already-existing production paths** in AP1–AP7 are the current forecast for both signed `scope` and `changeSurface` (exact literal paths, not broad globs): `src/shell/proposal-patch.ts`, `src/shell/file-write.ts`, `src/daemon/proposal-publication.ts`, `src/daemon/authority.ts`, `src/core/execution.ts`, `src/shell/repository.ts`, `src/daemon/approval-authority.ts`, `src/shell/documentation-git.ts`, `src/daemon/work-item-documentation.ts`, `ui/src/WorkItemWorkspace.tsx`, `ui/src/SignoffReview.tsx`, `src/core/stage-admission.ts`, `src/daemon/stage-settlement.ts`, `ui/src/ActivityWorkspace.tsx` and `ui/src/useWorkItemObservation.ts`. Verify the exact necessity of each at native signing; `ui/src/ReadinessWorkspace.tsx` and `ui/src/PreSignoffStageWorkspace.tsx` remain conditional consumers and are **not** included without proved change. An architecture-preserving same-layer split follows P6 §13 and GW-DOC-MINIMUM-CHANGE, never general scope expansion. New tests/manifest registrations are **separate pre-signing preparation** and are not automatically task changeSurface; include a test path only if authorized post-sign-off editing is actually forecast.

The task's required `concernIds` are the existing `core`, `shell`, `daemon`, `ui` and `verification`, subject to exact native authority closure. The intake's unchanged `core`/`daemon`/`ui`/`verification` concern set does not veto `shell`: `resolveEffectiveConcernIds` includes the *manifest path-derived concern* for `src/shell/**`, and the signed task independently declares it. No source WorkItem rewrite, new concern or configuration is needed. The registered concern minimum gates are `dependency-lock`, `typecheck` and `build`; include only independently relevant existing `r3-rp-*` preservation cases and the genuinely necessary new individually registered selectors from §6.4. These are registered, individually executed **baseline** gates; four passed and six did not. They are neither a validated V3 environment nor sufficiently qualified criterion proof.

**Acceptance/authority references:** use the full existing manifest IDs. `acceptanceRefs` are `GW-FR-211-READINESS-RETURN-CONTINUITY`, `GW-FR-212-APPROVAL-PURITY-AND-CURRENTNESS`, `GW-FR-222-APPROVAL-REVIEW-HIERARCHY`, `GW-FR-062-EXPLICIT-DOCUMENTATION-GIT-SAVE`, `GW-FR-063-DOCUMENTATION-GIT-STATUS`, `GW-FR-071-DOCUMENTATION-GIT-ELIGIBILITY`, `GW-FR-205-MONOTONIC-REACH-HISTORY` and `GW-FR-210-ASYNC-WORKFLOW-CONVERGENCE`. Supporting `authorityRefs` include `GW-FR-014-SOURCE-FRESHNESS`, `GW-FR-017-SOURCE-SIGNOFF-BINDING`, `GW-FR-018-SOURCE-CONSUMER-CLOSURE`, `GW-FR-072-REPOSITORY-LOCAL-GIT-IDENTITY`, `GW-FR-206-CURRENT-ATTENTION-PRECEDENCE` and the existing `GW-DOC-WORK-LIFECYCLE`, `GW-DOC-WORKBENCH-UX`, `GW-DOC-MARKDOWN-WORKBENCH`, `GW-DOC-WORK-ITEM-DOCUMENT-SYSTEM`, `GW-DOC-LIFECYCLE-CONTEXT`, `GW-DOC-TECHNICAL-ARCHITECTURE`, `GW-DOC-WORKBENCH-COMPONENT-ARCHITECTURE`, `GW-DOC-CANONICAL-CONTRACTS`, `GW-DOC-SPECIFICATION-STANDARD`, `GW-DOC-MINIMUM-CHANGE` and `GW-DOC-VALIDATION-STANDARD`. Their manifest `[refs]` resolution and all 15 source-path existences were confirmed at the audited baseline; their **actual selected committed R3 closure membership** still needs native proof.

| One proposed §40 `criterionProofs` binding per signed acceptanceRef | Registered test-first GATE target identities (§6.4); sufficiency and V3 results not yet established |
|---|---|
| `GW-FR-211-READINESS-RETURN-CONTINUITY` | `approval-return`; retain `r3-rp-review` if its distinct preservation assertion is needed. |
| `GW-FR-212-APPROVAL-PURITY-AND-CURRENTNESS` | All relevant `approval-publication-read`, `approval-publication-recovery`, `approval-git-toolbar`, `approval-git-settlement`, `approval-prerequisites`, `approval-package-membership`, `approval-current-review`, `approval-return`, `approval-signoff-result`, `approval-signed-history`; retain adequate `r3-rp-approval` proof. |
| `GW-FR-222-APPROVAL-REVIEW-HIERARCHY` | `approval-current-review`, `approval-signoff-result`, `approval-signed-history`; `approval-git-toolbar` for applicable corrective action. |
| `GW-FR-062-EXPLICIT-DOCUMENTATION-GIT-SAVE` | `approval-git-toolbar`, `approval-git-settlement`. |
| `GW-FR-063-DOCUMENTATION-GIT-STATUS` | `approval-git-toolbar`, `approval-git-settlement`. |
| `GW-FR-071-DOCUMENTATION-GIT-ELIGIBILITY` | `approval-git-settlement` and the exact toolbar blocker/refusal case. |
| `GW-FR-205-MONOTONIC-REACH-HISTORY` | `approval-return` and a **corrected** `approval-signed-history` that distinguishes signed blocking from subsequent human Return. |
| `GW-FR-210-ASYNC-WORKFLOW-CONVERGENCE` | `approval-publication-read`, `approval-git-toolbar`, `approval-current-review`. |

For each acceptanceRef, **exactly one binding** containing the sufficient distinct `{kind:"GATE",id}` targets is required. A gate registration or successful mechanical build is **not** a behavioral proof; the initial literal oracles leave the named §6.4 variants unverified, so these bindings remain a forecast rather than signed `criterionProofs`. Shared targets may serve multiple criteria only where their actual independent assertions establish each proposition. All targets must be signed `gateIds`, registered and available at V3. Do not invent an operation to satisfy the §40 carrier.

**Remaining P7 admission sequence (no circular gate):**

1. **Correct the invalid historical assertion and qualify the non-green observations only within the six originally specified behavior domains.** Any test change requires a fresh current user prompt identifying its exact filename and target behavior under AGENTS.md; historical fixture tests are not implicitly authorized. Do not change production, replace a real gate with an internal mock, or make failing tests pass by weakening oracles.
2. Establish minimal adequate tests for each materially distinct missing P6 §34.5/§12/§32/Return/sign-off invariant. For each selected case record its precise external input, independent literal oracle, expected pre-fix status, observed outcome, physical no-effect/recovery assertion and relevant B10/B11/A01–A13 acceptance. Retain necessary historical preservation cases. Prove native V3's **actual** serial execution environment, exact per-gate timeout sufficiency and executable material closure before qualifying `criterionProofs`; GitHub-runner setup and the separate five-minute routine-agent budget are not V3 proof.
3. Against the current committed R3 material, verify one `APPROVAL-SIMPLIFICATION` task's exact production scope, five effective concern IDs, full manifest authorities/gates and **one sufficient binding per acceptanceRef** under P6 §§13–14/18/40. Only then emit one `order-tasks` block for independent native R3 review and human Approval. **No executable block or signed authorization exists now.** Do not reactivate `R3-REPAIR-CLOSURE`.
4. After native sign-off, implement AP1–AP8 without broadening semantic ownership; run only admitted exact V3 and mechanical checks, independently audit deletions and safeguards, and keep actual AWB B12/A14 UAT separate.

**Disposition:** The six test files and ten selectors are registered with explicit version-bound gate-material provenance, and the 4-PASS/6-non-green baseline, confirmed package defects and invalid signed-history premise are documented **as verification facts**. The new material bindings require an updated exact R3 authority closure. Remaining test-definition corrections, V3 environment/runtime qualification, criterion sufficiency and human authority still prevent executable P7 sign-off. No product-scope expansion or production refactoring is authorized.
