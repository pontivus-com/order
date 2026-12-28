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

The authorized six-file test-first work now has **17 exact individually registered cases** after rejecting three nonqualifying cases: an artificially modified manifest was correctly classified as `STALE_AUTHORITY`, a malformed PLAN never reached R3, and attempted signed-then-unsigned history could not establish a new R3 Run without competing mutation custody. The two invalid prerequisite cases and unproved unsigned-history case were removed from both test sources and gate registration rather than retained as false product debt. Recorded [additional exact cases](https://github.com/pontivus-com/order/actions/runs/52255964496), [corrected Return](https://github.com/pontivus-com/order/actions/runs/52256614297), and [unsigned-history qualification](https://github.com/pontivus-com/order/actions/runs/52258012224) establish **10 PASS and 7 product-contract RED** across the retained cases; Return, Git hook postcondition, independent controlling-proof loss and browser supersession are all PASS. Earlier [baseline cases](https://github.com/pontivus-com/order/actions/runs/52248583090) remain preserved. GitHub Actions test results do not prove native V3 environment or signed readiness. The conditional R3 staging case was not added because an independently controlled R3 publication fixture was not established without test-harness inflation.

| Implemented file and exact gate identities | Tested outcome on the pre-refactor source | Remaining independent proof requirement |
|---|---|---|
| `tests/approval-publication-observation.test.ts`: `approval-publication-read`, `approval-publication-recovery`, `approval-publication-conflict` | **READ RED**: both GETs return wrong 409 `CURRENT_STATE_CONFLICT`, with no Run/decision/file mutation. **RECOVERY PASS**: one disposition, no repeat publication. **CONFLICT RED**: real incompatible R3 target yields generic 409 instead of typed `READINESS_PUBLICATION_CONFLICT`; no-effect evidence checked separately. | First-intent/new-file and safe absent/prefix/complete staging, unknown inspection and physical durability still require independent R3-specific proof where not established by `LC-R03`. `AP-SIM-PUBLICATION-STAGING` stays **conditional, not registered**; no invented target/staging internals. |
| `tests/approval-documentation-git.test.ts`: `approval-git-toolbar`, `approval-git-settlement`, `approval-git-postcondition` | **ALL PASS**: real reviewed Git toolbar commits governed paths without affecting unrelated staging; stale HEAD refuses; actual pre-commit hook changes committed governed bytes, postcondition refuses with `COMMIT_VERIFICATION_FAILED` and retains the advanced commit. | Tracked deletion, genuinely unavailable postcommit readback, local identity and active-Run blockers remain conditional on distinct uncovered public guarantees. Do not repeat successful Git consent, scope, stale HEAD or hook behavior. |
| `tests/approval-prerequisite-errors.test.ts`: `approval-prerequisites`, `approval-prereq-documentation`, `approval-prereq-integrity` | **SOURCE PASS**: valid source UPDATED yields existing 409 and no Approval. **DOCUMENTATION RED**: WorkItem-only uncommitted documentation yields generic 409 instead of `DOCUMENTATION_COMMIT_REQUIRED`. **INTEGRITY RED**: persisted cyclic committed dependency relation was accepted with HTTP 200 instead of safe internal 500. | `SIGNOFF_BASELINE_CONFLICT` and `SIGNOFF_PACKAGE_INVALID` remain **unqualified**: earlier proposed fixtures were invalid, not product failures, and were removed. Obtain genuine predicates distinct from upstream stale authority and pre-R3 PLAN validation before adding corresponding oracles. Preserve source/Save/stale/late conflict historical evidence. |
| `tests/approval-current-review.test.ts`: `approval-package-membership`, `approval-current-review`, `approval-controlling-proof`, `approval-review-supersession` | **MEMBERSHIP RED**: closure is not ID ordered. **CURRENT REVIEW RED**: unrelated history request masks current package authority. **CONTROLLING PROOF PASS**: genuine closure failure suppresses sign-off in an independently executed case. **SUPERSESSION PASS**: retained old hash cannot authorize new HEAD/package. | Unrelated Run/QA history failures, same-key placeholder admission and dirty relevant authoring are conditional on distinct unmet current-Review proof. The direct wrong-hash 409 and later negative assertion within a failing case are not substitutes for the two separately executed browser checks. |
| `tests/approval-return-continuity.test.ts`: `approval-return` | **PASS after test correction**: exact current Approval Return control visible, stays visible during unrelated package GET loss, explicitly selected R3 target admits enabled confirmation, and original human Return persists the lawful R3 receipt. Previous timeout arose from an unselected form target. | Retain generic strict reach/wrong owner/stale sequence coverage in `LC-S02`/`LC-P06`/`LC-P07`; do not create an omnibus `AP-SIM-RETURN-CONTROL-REFUSAL`. True simultaneous Save/publication/mutation custody requires additional proof only if not already sufficient at the existing domain boundary. |
| `tests/approval-signoff-result.test.ts`: `approval-signoff-result`, `approval-signed-history`, `approval-signoff-ambiguous` | **RESULT PASS**: lost response leaves one signed Approval/task. **SIGNED HISTORY PASS**: BLOCKED EXECUTION → explicit human Return → PLAN with immutable history and no current Approval. **AMBIGUOUS RED**: after successful server submission and unavailable readback, the UI leaves Approval Review and cannot retain the submitted approver's visible form; no blind duplicate submission asserted. | A later **unsigned AWAITING_SIGNOFF after prior signed** remains unqualified. `AP-SIM-UNSIGNED-HISTORY` was withdrawn after two invalid fixture attempts to start a new R3 Run under competing mutation custody; do not keep its selector. A smaller legitimate causal public scenario is required before adding any replacement. Preserve `R3-RP-APPROVAL` for late material drift and repeat-signoff refusal. |

**Gate qualification.** The retained package now has **17 individually registered selectors** and exact P6 §14 `materialRefs`; ten passed and seven exercise genuine pre-refactor contract failures. All current tests remain ≤25 lines each and all six files ≤150 lines; no internal modules were mocked and no extra fixture framework was added. The three rejected test cases and their selectors have been removed. **Native V3 remains unverified**: the connected Order checkout was found behind GitHub; real locked dependencies, Vite `dist/`, Playwright Chromium and exact OpenCode binary must be established in the current signed candidate. `runRequiredGates` executes signed gates serially and in signed order; preserve the `dependency-lock` → `build` → browser prerequisites and per-case bounds. This is not a universal five-minute V3 limit. Gate registration and GitHub Actions test-first RED/GREEN evidence do not independently establish current R3 material closure or complete §40 criterion sufficiency. B12/A14 remains separate AWB UAT.

### 6.5 Final P7 task contract, criterion bindings and admission

**One task:** `APPROVAL-SIMPLIFICATION`, `dependsOn=[]`, `exclusions=[]`, with the single bounded AP1–AP8 correction and no new runtime operation (`operationIds=[]` when the §40 carrier is instantiated). The **15 already-existing production paths** in AP1–AP7 are the current forecast for both signed `scope` and `changeSurface` (exact literal paths, not broad globs): `src/shell/proposal-patch.ts`, `src/shell/file-write.ts`, `src/daemon/proposal-publication.ts`, `src/daemon/authority.ts`, `src/core/execution.ts`, `src/shell/repository.ts`, `src/daemon/approval-authority.ts`, `src/shell/documentation-git.ts`, `src/daemon/work-item-documentation.ts`, `ui/src/WorkItemWorkspace.tsx`, `ui/src/SignoffReview.tsx`, `src/core/stage-admission.ts`, `src/daemon/stage-settlement.ts`, `ui/src/ActivityWorkspace.tsx` and `ui/src/useWorkItemObservation.ts`. Verify the exact necessity of each at native signing; `ui/src/ReadinessWorkspace.tsx` and `ui/src/PreSignoffStageWorkspace.tsx` remain conditional consumers and are **not** included without proved change. An architecture-preserving same-layer split follows P6 §13 and GW-DOC-MINIMUM-CHANGE, never general scope expansion. New tests/manifest registrations are **separate pre-signing preparation** and are not automatically task changeSurface; include a test path only if authorized post-sign-off editing is actually forecast.

The task's required `concernIds` are the existing `core`, `shell`, `daemon`, `ui` and `verification`, subject to the exact native authority closure. The WorkItem intake's `core`/`daemon`/`ui`/`verification` concerns do not veto `shell`: `resolveEffectiveConcernIds` derives it from required `src/shell/**` paths, and the signed task independently declares it. No source rewrite or new concern is needed. Required mechanical gates are `dependency-lock`, `typecheck` and `build`; include only genuinely relevant historical `r3-rp-*` preservation cases and current individual Approval selectors. **Current verified baseline: 10 PASS, 7 product RED; native V3 and exact signed sufficiency unproved.**

**Acceptance/authority references:** use the full existing manifest IDs. `acceptanceRefs` are `GW-FR-211-READINESS-RETURN-CONTINUITY`, `GW-FR-212-APPROVAL-PURITY-AND-CURRENTNESS`, `GW-FR-222-APPROVAL-REVIEW-HIERARCHY`, `GW-FR-062-EXPLICIT-DOCUMENTATION-GIT-SAVE`, `GW-FR-063-DOCUMENTATION-GIT-STATUS`, `GW-FR-071-DOCUMENTATION-GIT-ELIGIBILITY`, `GW-FR-205-MONOTONIC-REACH-HISTORY` and `GW-FR-210-ASYNC-WORKFLOW-CONVERGENCE`. Supporting `authorityRefs` include `GW-FR-014-SOURCE-FRESHNESS`, `GW-FR-017-SOURCE-SIGNOFF-BINDING`, `GW-FR-018-SOURCE-CONSUMER-CLOSURE`, `GW-FR-072-REPOSITORY-LOCAL-GIT-IDENTITY`, `GW-FR-206-CURRENT-ATTENTION-PRECEDENCE` and the existing `GW-DOC-WORK-LIFECYCLE`, `GW-DOC-WORKBENCH-UX`, `GW-DOC-MARKDOWN-WORKBENCH`, `GW-DOC-WORK-ITEM-DOCUMENT-SYSTEM`, `GW-DOC-LIFECYCLE-CONTEXT`, `GW-DOC-TECHNICAL-ARCHITECTURE`, `GW-DOC-WORKBENCH-COMPONENT-ARCHITECTURE`, `GW-DOC-CANONICAL-CONTRACTS`, `GW-DOC-SPECIFICATION-STANDARD`, `GW-DOC-MINIMUM-CHANGE` and `GW-DOC-VALIDATION-STANDARD`. Their manifest `[refs]` resolution and all 15 source-path existences were confirmed at the audited baseline; their **actual selected committed R3 closure membership** still needs native proof.

| One proposed §40 `criterionProofs` binding per signed acceptanceRef | Registered test-first GATE target identities (§6.4); sufficiency and V3 results not yet established |
|---|---|
| `GW-FR-211-READINESS-RETURN-CONTINUITY` | `approval-return`; `r3-rp-review` if its distinct historical preservation assertion remains necessary. |
| `GW-FR-212-APPROVAL-PURITY-AND-CURRENTNESS` | `approval-publication-read`, `approval-publication-recovery`, `approval-publication-conflict`, `approval-prerequisites`, `approval-prereq-documentation`, `approval-prereq-integrity`, `approval-package-membership`, `approval-current-review`, `approval-controlling-proof`, `approval-review-supersession`, `approval-git-toolbar`, `approval-git-settlement`, `approval-git-postcondition`, `approval-return`, `approval-signoff-result`, `approval-signed-history`, `approval-signoff-ambiguous`; retain independently needed `r3-rp-approval`. **Remaining code/uncertainty oracles are not yet supplied by this list.** |
| `GW-FR-222-APPROVAL-REVIEW-HIERARCHY` | `approval-current-review`, `approval-controlling-proof`, `approval-review-supersession`, `approval-signoff-result`, `approval-signoff-ambiguous`, `approval-signed-history`; Git corrective action in `approval-git-toolbar`. |
| `GW-FR-062-EXPLICIT-DOCUMENTATION-GIT-SAVE` | `approval-prereq-documentation`, `approval-git-toolbar`, `approval-git-settlement`, `approval-git-postcondition`. |
| `GW-FR-063-DOCUMENTATION-GIT-STATUS` | `approval-prereq-documentation`, `approval-git-toolbar`, `approval-git-settlement`, `approval-git-postcondition`. |
| `GW-FR-071-DOCUMENTATION-GIT-ELIGIBILITY` | `approval-git-toolbar`, `approval-git-settlement`, `approval-git-postcondition`; genuine blocker-only case if existing evidence is insufficient. |
| `GW-FR-205-MONOTONIC-REACH-HISTORY` | `approval-return`, `approval-signed-history`; later unsigned episode has **no qualified dedicated test** and must not be inferred from signed Return alone. |
| `GW-FR-210-ASYNC-WORKFLOW-CONVERGENCE` | `approval-publication-read`, `approval-publication-recovery`, `approval-git-toolbar`, `approval-current-review`, `approval-controlling-proof`; any asserted observation outage must be independently executed. |

For each acceptanceRef, **exactly one binding** containing the sufficient distinct `{kind:"GATE",id}` targets is required. A gate registration or successful mechanical build is **not** a behavioral proof; the initial literal oracles leave the named §6.4 variants unverified, so these bindings remain a forecast rather than signed `criterionProofs`. Shared targets may serve multiple criteria only where their actual independent assertions establish each proposition. All targets must be signed `gateIds`, registered and available at V3. Do not invent an operation to satisfy the §40 carrier.

**Remaining P7 admission sequence (no circular gate):**

1. **Test-first corrections completed for the retained cases.** Six existing files now contain seventeen individually registered literal cases: ten PASS and seven genuinely contract RED. The Return test is GREEN after explicit target selection; actual Git hook postcondition, current controlling-proof refusal and hash supersession are GREEN. Invalid `AP-SIM-PREREQ-MIXED`/`AP-SIM-PREREQ-INVALID`/`AP-SIM-UNSIGNED-HISTORY` fixtures were withdrawn and their gates removed. Do not resurrect them without a genuinely admitted causal fixture, weaken the seven RED or add duplicate generic Return cases. The conditional `AP-SIM-PUBLICATION-STAGING` was **not created**.
2. **Open proof only:** positively safe first-intent/partial-staging R3 publication and unavailable inspection; genuine `SIGNOFF_BASELINE_CONFLICT` and `SIGNOFF_PACKAGE_INVALID` producing predicates (earlier artificial fixtures do not qualify); deleted-document and unavailable Git readback where not already covered; source/Save and impossible-correspondence integrity subcases; unrelated Run/QA/history uncertainty; and a valid later unsigned Approval episode. Add no test unless its exact public input/oracle is proved feasible within ≤25 lines/test, ≤150 lines/file and at most two small helpers; existing tests and registered proof take precedence. Synchronize the existing stale Order checkout (no clone/worktree), verify native dependencies/Chromium/OpenCode/build and exact material closure before claiming V3 readiness.
3. Against the current committed R3 material, verify one `APPROVAL-SIMPLIFICATION` task's exact production scope, five effective concern IDs, full manifest authorities/gates and **one sufficient binding per acceptanceRef** under P6 §§13–14/18/40. Only then emit one `order-tasks` block for independent native R3 review and human Approval. **No executable block or signed authorization exists now.** Do not reactivate `R3-REPAIR-CLOSURE`.
4. After native sign-off, implement AP1–AP8 without broadening semantic ownership; run only admitted exact V3 and mechanical checks, independently audit deletions and safeguards, and keep actual AWB B12/A14 UAT separate.

**Disposition:** The bounded test-first work has 17 registered, size-compliant cases with GitHub Actions evidence: 10 PASS and 7 valid pre-refactor contract RED. Return is qualified and previous invalid test premises have been removed. Remaining distinct acceptance predicates and native V3 execution/material qualification prevent a complete signed P7 package. Do not create an `order-tasks` block or claim human sign-off until exact eight-criterion proof sufficiency and current R3 authority are established. No production implementation or unrelated refactoring was performed.
