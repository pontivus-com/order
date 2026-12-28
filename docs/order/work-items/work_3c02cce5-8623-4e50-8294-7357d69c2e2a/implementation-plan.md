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

**APPROVAL-SIMPLIFICATION** remains one unsigned task with no predecessor. The existing `39e34977` implementation candidate is unaccepted P8 evidence, not proof of task sign-off or completed AP1–AP8. Finish the minimum one-owner flow from R3 acceptance to signed Execution under [R2](requirements.md) and [DESIGN §7](solution-design.md), removing redundant decisions, inspection copies and UI vetoes without weakening required safeguards. [Research R12–R19](research.md) identifies the original source evidence. Keep §§1–5 and the completed R3-REPAIR-CLOSURE task as history; do not re-execute it.

### 6.2 Ordered implementation and deletion checkpoints

**Single-authorization execution contract.** AP1–AP8 remain internal steps of the **one** `APPROVAL-SIMPLIFICATION` task in §6.5, not eight independently signed ExecutionTasks. After its current R3 material and eight criterion bindings receive independent human sign-off, execute the complete batch set below in one coordinated implementation handoff. No per-AP operator approval, new branch, additional task block, invented milestone or repeated P7 review is required. At each internal handoff audit the changed semantic ownership, callers, dependency direction and retained guards under DESIGN §§7.2/7.8. A known pre-refactor RED assigned to a later batch is not a reason to interrupt an earlier batch. Repair local failures at the owning source and continue; stop only the affected work for a missing mandatory proof, changed authority/contract, unapproved signed scope, unsafe shared effect or independently identified architectural divergence. Preserve required final V3–V7 and human boundaries.

| Step and evidence | Existing owners and required change | Check before proceeding |
|---|---|---|
| AP1 · R12 · DESIGN §7.3 | In `src/shell/file-write.ts` reuse the writer's physical target **and original-intent sibling-staging** observation as a strictly read-only proof: no-follow descriptor, stable inode/owner/mode/link/bytes and original intent/base/postimage correspondence. `src/shell/proposal-patch.ts` and `src/daemon/proposal-publication.ts` preserve typed first-admission drift, original consent, single guarded writer and recovery. Do not add a second staging rule or repair writer. | A01–A03. Check both GETs have no file/SQL/Git effects; prove recoverable absence/prefix/complete staging versus incompatible/unknown custody. An unsafe or incomplete observation must not produce a false pending or conflict verdict. |
| AP2 · R13–R15 · DESIGN §7.4 | In `src/daemon/authority.ts` stop reducing failed artifact reads or invalid receipt membership to false/null currentness; preserve the first proved source/authority cause. In `src/core/execution.ts` distinguish an impossible conformed-to-committed mapping from author-controlled PLAN defects at `assertCriterionVerificationSufficiency`, without a duplicate daemon validator. In `src/shell/repository.ts` preserve Git execution failure distinct from positive absence. | A07–A08. Recheck PLAN admission, V0, authoring, repaired-owner precedence, signed freshness and HTTP 404 boundaries; preserve deterministic invalid-task rejection and failure ownership. |
| AP3 · R12–R15 · DESIGN §§7.3–7.4 | In `src/daemon/approval-authority.ts` integrate AP1–AP2 before stale inference. Resolve internal event/artifact relationships in their owning context. Replace catch-as-absence and first-mismatch exits with complete qualified differences. Reuse immutable bytes across `computeSignoffPackage`, `rematerializeCommittedApprovalClosure` and PLAN parsing. Map proven task input locally. Return ID-ordered membership from `observeSignoffPackageArtifacts`. | A04–A10. Compare package and closure GET, stale reconciliation and sign-off. Preserve semantic hash projection, separate source and Order origins, actual 404s, same-identity proof and graph rollback. |
| AP4 · R16 · DESIGN §7.5 | In `src/shell/documentation-git.ts` verify deleted and written paths using positive tree evidence. In `src/daemon/work-item-documentation.ts` replace prefix matching in `commitAndSettleDocumentation` and distinguish proved postcondition failure from inconclusive settlement. In `ui/src/WorkItemWorkspace.tsx` refresh the existing Git key on adoption and remove the toolbar's indirect every-Run veto. | A04–A06. Follow the actual toolbar through frozen consent and readback. Preserve blockers, dirty edits, physical custody, active Run exclusion and unrelated index contents. No automatic commit or reset. |
| AP5 · R17 · DESIGN §7.6 | In `ui/src/WorkItemWorkspace.tsx` narrow `packageConfirmed`, remove the indirect `workflowMutationsDisabled` veto and stop using `pendingR3Publication` to hide data or override a typed refusal. Retain the polling and material refresh needed by terminal publication. Separate prospective closure proof from historical list errors. In `ui/src/SignoffReview.tsx` use the same current selection and local safety decision for verdict, button and dispatch. | A09–A10. Check unrelated outage, missing causal proof, changed key, same-key recovery, obsolete response and persistent prerequisite guidance. Keep historical queries for their actual consumers. |
| AP6 · R18 · DESIGN §7.6 | In `src/core/stage-admission.ts` eliminate duplicate Return publication admission while retaining the direct canonical `stageReturnIsAdmitted` predicate. Retain `src/daemon/stage-currentness.ts`'s human-epoch selector subject to task-scope reconciliation; in `src/daemon/stage-settlement.ts` supply actual retained signed Approval and cited review causes to reached-stage derivation. In `ui/src/WorkItemWorkspace.tsx` and `ui/src/ActivityWorkspace.tsx` reuse the same current decision facts where applicable, remove the epoch-blind latest-Run fallback, unconditional Run requirement and generic `CONVERGING` veto from Return (not Accept); retain a real mutation/effect veto. | A11. Compare rendered Return with submit-time pure admission and final transactional recheck, including persisted-source Return, exact decision sequence and genuine provider/Save/publication drainage. No message-based admission and no weakening of signed command fences. |
| AP7 · R19 · DESIGN §§7.6–7.7 | In `ui/src/useWorkItemObservation.ts` apply ordered human decisions before any last-Approval fallback: a later unsigned Return is unsigned, while older signed Approvals remain explicitly inspectable. In `ui/src/SignoffReview.tsx` preserve submitted WorkItem/hash/approver/prior Approval identities, and establish uncertain settlement only from a uniquely new matching Approval, exact tasks and consistent phase; unavailable prior history or readback stays unproved. Reuse existing `WorkItemWorkspace.tsx` selection and `useWorkItemCommands.ts` reporter. | A12–A13. Verify signed→returned→new unsigned selection, old Approval inspection, refresh/late drift, result loss and repeat submission without inventing authority or replaying sign-off. |
| AP8 · B10–B12 · DESIGN §§7.8–7.9 | Review the integrated diff against each deletion and retained consumer. Remove redundant branches and reconcile actual scope. Apply GW-DOC-MINIMUM-CHANGE §§6–10 and independent FCIS, DRY, ownership and behavioral review. | Record actual individual results and limitations. Keep A14 separate. No line-count target, new architecture sensor or omnibus test job. |

#### Coordinated batch task set

**B0 — One authorization, then uninterrupted execution.** Before any production edit, the independent R3 reviewer selects the current PLAN/R3/source/manifest and exact §6.5 task, resolves all eight criterion bindings, and obtains the one required human Approval. The existing GitHub-only source/CI proof is preparation, not that signature. B0 has **no implementation change surface**. B1–B4 are **internal work packets of that same signed task**; their IDs are scheduling labels, never additional `tasks[]`, approval states or separately signed dependencies.

| Internal batch / constituent tasks | Required predecessors and exclusive path custody | Exit obligation; permitted continuation |
|---|---|---|
| **B1 — Publication, error ownership and package**: AP1, AP2, AP3 | B0. The seven first-owned paths are `src/shell/proposal-patch.ts`, `src/shell/file-write.ts`, `src/daemon/proposal-publication.ts`, `src/daemon/authority.ts`, `src/core/execution.ts`, `src/shell/repository.ts`, `src/daemon/approval-authority.ts`. AP1 and AP2 can be prepared on disjoint paths; AP3 integrates both before acceptance. | Physical and read-only R3 custody; one publisher; complete typed prerequisite and integrity classification; one hash-stable package/ID-ordered closure. **Eleven** exact case identities: five `approval-publication-*`, five `approval-prereq*` / `approval-prerequisites`, and `approval-package-membership`. Preserve the historical R3 original writer and unchanged legitimate source refusal. Do not require an AP1/API code to pass before its AP3 consumer exists. |
| **B2 — Reviewed Git and prospective Review**: AP4, AP5 | B1. Four newly owned paths: `src/shell/documentation-git.ts`, `src/daemon/work-item-documentation.ts`, `ui/src/WorkItemWorkspace.tsx`, `ui/src/SignoffReview.tsx`. A **single UI writer** holds both UI paths through B3; no parallel edits to them. | Six `approval-git-*` cases retain correct consent, path-only Git, hooks, deletion, readback, identity and stale-HEAD behavior; `approval-current-review`, `approval-controlling-proof` and `approval-review-supersession` prove current Review independently of unrelated history and refusal on missing/superseded proof. **Nine** exact cases. |
| **B3 — Human Return and sign-off/history**: AP6, AP7 | B2. Five newly owned paths: `src/core/stage-admission.ts`, `src/daemon/stage-currentness.ts`, `src/daemon/stage-settlement.ts`, `ui/src/ActivityWorkspace.tsx`, `ui/src/useWorkItemObservation.ts`; the same UI writer continues in `ui/src/WorkItemWorkspace.tsx` and `ui/src/SignoffReview.tsx`. | `approval-return` and four `approval-signoff-*` / `approval-signed-history` / `approval-unsigned-history` cases: Return still respects true effects and reach; uncertain submission retains the approver and exact settled identity; earlier signed/later unsigned state is correctly selected without stale predecessor veto. **Five** exact cases. |
| **B4 — Consolidated independent acceptance**: AP8 | B1–B3 integrated; **no new production file ownership**. The integration coordinator freezes one actual cumulative diff; an independent reviewer does not edit it. | Verify all **25** Approval cases, **nine** historical `r3-rp-*` preservation cases and the **three** existing mechanical gates (`dependency-lock`, `typecheck`, `build`), each by its exact registered identity and applicable signed V3 order. Perform V4 independent semantic review, V5 architecture/Functional Pyramid review, V6 reduction and V7 invalidation-aware recheck. The eleven original contract RED cases must pass after their owning correction; preserve the fourteen original GREEN cases and actual negative/recovery safeguards. |

**Dispatch and publication discipline.** The integration coordinator assigns a single active writer to each path, records dependency handoffs as changed symbols/contract evidence (not narrative progress requests), and joins the cumulative changes on `release/v0.6.0`. Execute B1 → B2 → B3 without soliciting the operator between AP steps. Gate evidence is **impact-bounded** at packet boundaries: run only affected, individually named existing selectors where authorized, and retain independent conclusions for unaffected propositions; no new test editing, suite campaign or test-only runner is authorized by this schedule. Stage coordinated Git blobs/tree changes, audit the complete diff, and publish only coherent GitHub milestones rather than one CI-triggering push per AP step. A new source path, semantic owner, public contract or dependency outside §6.3 is a genuine authority decision and must not be smuggled into the batch. At B4 conclude only from actual green required results and the independent minimum-sufficient diff, not the task forecast.

**B4 independent result — BLOCKED, not complete (GitHub candidate `39e34977`, 2026-12-28).** [Integrated run 52279183045](https://github.com/pontivus-com/order/actions/runs/52279183045) passed all 25 Approval cases but only 1/9 historical R3 preservation cases on both attempts; the eight failures include missing fixture-derived Runs/proposals, timed-out Git operations and UI expectations. First attribute each failure against the unchanged historical oracle and comparable prechange source/fixture before assigning a product correction; do not relax tests, extend timeouts by default or create an omnibus runner. **Architectural closure is independently incomplete:** the new publication observer covers target but not original-intent staging custody and reads a pathname after lstat; `src/daemon/authority.ts` still collapses read failure to null/false; `src/core/execution.ts` still marks impossible conformed/committed correspondence as deterministic PLAN error; `src/core/stage-admission.ts` repeats Return publication admission; `src/daemon/stage-settlement.ts` does not supply cited signed review events; `ui/src/ActivityWorkspace.tsx` retains generic Return convergence veto; `ui/src/WorkItemWorkspace.tsx` retains an epoch-blind current-R3 fallback; `ui/src/useWorkItemObservation.ts` can default to the last signed Approval after an unsigned Return. These are exact existing-owner AP1/AP2/AP6/AP7 obligations, not a request for new features. The ten changed production paths and six unchanged forecast paths require V4/V5/V6 owner-by-owner disposition, not a file-count verdict. `src/daemon/stage-currentness.ts` was outside the original 15-path scope but is in the revised **unsigned** 16-path forecast: reconcile actual scope and B0 authority before claiming a signed implementation. **Closure order:** resolve authority/scope; qualify the eight historical failures; complete only evidenced AP1–AP7 gaps; independently audit the cumulative minimum-sufficient diff and retained consumers; rerun affected exact V3 and invalidated V7 gates. No test edits, new task, branch, semantic owner or infrastructure are authorized by this disposition. B12/A14 installation UAT and public release remain separate.

### 6.3 Minimum change forecast

The sixteen exact production paths in AP1–AP7, including the proven `src/daemon/stage-currentness.ts` currentness correction, form the forecast for both `scope` and `changeSurface`. Only paths assigned edits qualify. For AP6 pass the existing decision input directly to the matching Return region. Check the embedded activity consumers in `ui/src/ReadinessWorkspace.tsx` and `ui/src/PreSignoffStageWorkspace.tsx` before signing. Include either path only if the identical current input must cross that component. Do not substitute current input for a different inspected Run. For AP7 preserve access to older signed selections through the no-current-package branch of `SignoffReview.tsx`.

References to consumers being checked do not grant edits. Use the existing `ui/src/documentation-git.tsx` projection, hash-keyed queries, source inspection, HTTP transport, coordinator, signed execution and QA unchanged unless evidence requires a revised forecast before signing. Include any separately authorized test paths explicitly. Keep `dependsOn = []` and `exclusions = []`, with no wildcard expansion.

Use the registered `core`, `shell`, `daemon`, `ui` and `verification` concerns for the corresponding final paths. The source WorkItem lists core, daemon, ui and verification. The shell change is required by R12/R16 and the existing manifest shell concern. Verify closure membership against the actual reviewed material before admission. Do not rewrite the original request. No new schema, state, configuration, migration, API, service or runtime dependency is forecast. Verification registration is separate signing preparation. Apply the existing S8/S9 same-layer variance rule if a physical split is indispensable.

### 6.4 Exact minimum behavioral proof selection

**Completed bounded test-first preparation (2026-12-28): 25 exact cases in six files, 14 PASS and 11 expected pre-refactor RED.** Each case has an individual manifest selector, bounded timeout and actual `materialRefs`. All test bodies are ≤25 lines, each file ≤150 lines, at most two small helpers, no internal mocks or new fixture framework. Tests invoke real HTTP, browser, domain commands, Git or hard persistence invariants. Do not weaken a legitimate RED to make it pass.

| Existing file / individual registered gates | Actual literal behavior and pre-fix result | Preservation boundary |
|---|---|---|
| `tests/approval-publication-observation.test.ts`: `approval-publication-read`, `approval-publication-recovery`, `approval-publication-conflict`, `approval-publication-staging`, `approval-publication-unknown` | **2 PASS / 3 RED.** Both read-only pending GETs and accepted R3 with physically absent new-file target return generic `CURRENT_STATE_CONFLICT` instead of `READINESS_PUBLICATION_PENDING`; incompatible original R3 target returns generic instead of `READINESS_PUBLICATION_CONFLICT`. No GET effect. Repeat recovery creates one disposition, and a proved unreadable target is not mislabeled as pending/conflict. | Existing `LC-R03` covers `BEFORE_INTENT`, `INTENT_POSTIMAGE`, `ADOPTED` original writer custody and one settlement. Retain R3 receipt/effect invariants; no private staging matrix or second writer. |
| `tests/approval-documentation-git.test.ts`: `approval-git-toolbar`, `approval-git-settlement`, `approval-git-postcondition`, `approval-git-deletion`, `approval-git-readback`, `approval-git-identity` | **6 PASS.** Actual reviewed toolbar/Git path-only commit retains unrelated staging; stale HEAD refused. A real pre-commit hook altering governed bytes and a real post-commit hook removing committed blob bytes both refuse verified settlement without resetting the advanced commit. Tracked archive-marker deletion uses null hash; absent repository-local identity refuses before effect. | Retain active-Run/Save/operation blockers and rechecks under P6 §32, without duplicating existing successful Git operations. |
| `tests/approval-prerequisite-errors.test.ts`: `approval-prerequisites`, `approval-prereq-documentation`, `approval-prereq-integrity`, `approval-prereq-invalid`, `approval-prereq-baseline` | **1 PASS / 4 RED.** Valid changed originating source correctly refuses ordinary 409. Uncommitted WorkItem-only docs wrongly lack `DOCUMENTATION_COMMIT_REQUIRED`. A positively persisted R3↔PLAN dependency cycle incorrectly returns 200 instead of internal `INTERNAL_ERROR`/500. A lawful R3 reached with missing PLAN `criterionProofs` yields generic 409, not `SIGNOFF_PACKAGE_INVALID`; genuinely missing committed non-WorkItem verification material yields generic 409, not `SIGNOFF_BASELINE_CONFLICT`. GET preserves Approval membership. | Together with publication, **all five P6 §34.5 codes** have literal oracles. Do not override genuine `STALE_AUTHORITY`/source/Save precedence; preserve `LC-W04/W05/W06` and `R3-RP-APPROVAL` for prior source, Save, stale and late-drift scenarios. |
| `tests/approval-current-review.test.ts`: `approval-package-membership`, `approval-current-review`, `approval-controlling-proof`, `approval-review-supersession` | **2 PASS / 2 RED.** Wrong prospective closure ID ordering and unrelated Approval-history query veto are RED. Independently lost controlling closure correctly refuses sign-off; superseded retained hash cannot sign replacement package (PASS). | Historical Run/QA queries must not authorize or veto fresh current proof; retain distinct current closure, hash and effect admission. |
| `tests/approval-return-continuity.test.ts`: `approval-return` | **1 PASS.** Explicit lawful R3 Return remains available during unrelated package GET loss and persists exact human decision/destination. | `LC-S02`, `LC-P06`, `LC-P07` already test strict reached-stage and wrong owner/sequence negatives. No duplicate general Return test. |
| `tests/approval-signoff-result.test.ts`: `approval-signoff-result`, `approval-signed-history`, `approval-signoff-ambiguous`, `approval-unsigned-history` | **2 PASS / 2 RED.** Lost response leaves one immutable Approval/task without replay; BLOCKED EXECUTION → explicit human Return to PLAN retains history. Under response/readback loss, the UI loses the submitted approver/Review (RED). Following a proved signed human Return to R3/ACTIVE, the current browser cannot offer a fresh Readiness Start because predecessor observation is stale (RED); its later unsigned/historical assertions remain downstream until AP6 fixes Start. | Keep current unsigned vs earlier signed authority separate, with immutable historic Approval inspectable and no inferred latest-Approval authorization. |

**Exact GitHub Actions evidence:** [original baseline](https://github.com/pontivus-com/order/actions/runs/52248583090), [publication conflict, hook and Review](https://github.com/pontivus-com/order/actions/runs/52255964496), [Return correction](https://github.com/pontivus-com/order/actions/runs/52256614297), [staging and invalid PLAN](https://github.com/pontivus-com/order/actions/runs/52261383518), [tracked deletion](https://github.com/pontivus-com/order/actions/runs/52261951245), [unreadable target and missing baseline](https://github.com/pontivus-com/order/actions/runs/52262505003), [later unsigned browser Start](https://github.com/pontivus-com/order/actions/runs/52263102565), [persisted cyclic integrity](https://github.com/pontivus-com/order/actions/runs/52263353528), [Git identity](https://github.com/pontivus-com/order/actions/runs/52263992324). Incorrect earlier test fixtures for manifest stale, pre-R3 invalid PLAN and unsigned Run-start custody were corrected/replaced; their results do not count as product RED.

**Gate qualification.** All 25 literal selectors have exact test files and required four imported fixture sources, plus `package.json` and `bun.lock` in `materialRefs`; original `r3-rp-*` and mechanical gates are preserved. Signed V3 executes gates serially, with `dependency-lock` and `build` before browser prerequisites and each gate's bounded timeout. The GitHub runner had the existing Vite `dist/`, Chromium and SHA-256-proved OpenCode v2.4.4. **GitHub-only boundary:** the recorded Actions runs establish pinned source/toolchain and exact-case evidence, not runtime-issued V3 `GATE_PASSED` events or native human sign-off. Requalify the committed PLAN/R3 closure after these exact gate material changes. B12/A14 remains real-installation UAT.

### 6.5 GitHub-only P7 readiness closure and one task candidate

**P7-01 — Source identity: VERIFIED for GitHub.** The authorized integration branch is `release/v0.6.0`, with source and verification-material audit baseline `0fa2e95df670284f57870452baab4c07b3d49429`. The existing PR Verification workflow checks out the exact PR merge candidate and asserts its source-parent identity; there is **no local checkout synchronization step** in this GitHub-only process. Recheck the branch HEAD after any further GitHub commit before human review.

**P7-02 — GitHub checks: VERIFIED for their actual scope.** [PR Verification run 52264685651](https://github.com/pontivus-com/order/actions/runs/52264685651) passed pinned Node/Bun, dependency-lock, format, lint, typecheck, build and package integrity against the named branch. PLAN §6.4's 25 exact behavioral cases have separate pinned GitHub Actions evidence: 14 GREEN and 11 expected pre-refactor RED. Those RED cases are **acceptance oracles**, not a reason to change test expectations before AP1–AP7. GitHub build/Actions checks do not assert that an Order runtime has executed its signed V3 gates or that human sign-off occurred.

**P7-03 — GitHub committed authority/material snapshot: STATICALLY VERIFIED.** The committed GitHub source contains the 16 required existing production paths, including the initially omitted stage-currentness owner, for this updated unsigned forecast. The eight exact acceptance refs and 16 supporting authority refs resolve in the current `pontivus-order.toml` and their sources are committed under the applicable P1–P6 selections. The five declared concerns are `core`, `shell`, `daemon`, `ui`, `verification`; all three concern-required mechanical gates resolve. All 25 new exact selectors and nine existing `r3-rp-*` preservation gates resolve, including test/helper/lock `materialRefs`. Git commit/blob identity pins these **repository bytes**; it does **not** create or verify Order's runtime ArtifactRef IDs, conformance receipts, signed R3 package or a human decision. This separate approval authority cannot be inferred from GitHub history.

**P7-04 — Single complete task definition: PREPARED, UNSIGNED.** The following literal §13/§40 candidate has **one** task, the 16 scoped production paths, complete signed-gate forecast (3 mechanical + 9 historical preservation + 25 Approval), eight nonempty unique criterion bindings, 16 authority refs, five concerns and no additional operations. It is intentionally fenced as JSON, **not `order-tasks`**, because GitHub source review does not constitute a native P7 sign-off. Upon actual independent R3/human approval, the reviewer must transfer this verified payload into exactly one admitted `order-tasks` carrier against the selected current material—never treat its presence here as authorization.

```json
{
  "version": 1,
  "tasks": [
    {
      "id": "APPROVAL-SIMPLIFICATION",
      "objective": "Implement the existing AP1–AP8 Approval simplification at canonical owners, eliminate duplicate gating and error classification while retaining source, Git, Run, Return, signed-history and recovery safeguards; pass exact new and historical regression gates and independently audit the integrated change. AWB installation UAT remains separate.",
      "dependsOn": [],
      "scope": [
        "src/core/execution.ts", "src/core/stage-admission.ts", "src/daemon/approval-authority.ts",
        "src/daemon/authority.ts", "src/daemon/proposal-publication.ts", "src/daemon/stage-currentness.ts",
        "src/daemon/stage-settlement.ts",
        "src/daemon/work-item-documentation.ts", "src/shell/documentation-git.ts", "src/shell/file-write.ts",
        "src/shell/proposal-patch.ts", "src/shell/repository.ts", "ui/src/ActivityWorkspace.tsx",
        "ui/src/SignoffReview.tsx", "ui/src/WorkItemWorkspace.tsx", "ui/src/useWorkItemObservation.ts"
      ],
      "exclusions": [],
      "acceptanceRefs": [
        "GW-FR-211-READINESS-RETURN-CONTINUITY", "GW-FR-212-APPROVAL-PURITY-AND-CURRENTNESS",
        "GW-FR-222-APPROVAL-REVIEW-HIERARCHY", "GW-FR-062-EXPLICIT-DOCUMENTATION-GIT-SAVE",
        "GW-FR-063-DOCUMENTATION-GIT-STATUS", "GW-FR-071-DOCUMENTATION-GIT-ELIGIBILITY",
        "GW-FR-205-MONOTONIC-REACH-HISTORY", "GW-FR-210-ASYNC-WORKFLOW-CONVERGENCE"
      ],
      "changeSurface": [
        "src/core/execution.ts", "src/core/stage-admission.ts", "src/daemon/approval-authority.ts",
        "src/daemon/authority.ts", "src/daemon/proposal-publication.ts", "src/daemon/stage-currentness.ts",
        "src/daemon/stage-settlement.ts",
        "src/daemon/work-item-documentation.ts", "src/shell/documentation-git.ts", "src/shell/file-write.ts",
        "src/shell/proposal-patch.ts", "src/shell/repository.ts", "ui/src/ActivityWorkspace.tsx",
        "ui/src/SignoffReview.tsx", "ui/src/WorkItemWorkspace.tsx", "ui/src/useWorkItemObservation.ts"
      ],
      "gateIds": [
        "dependency-lock", "typecheck", "build", "r3-rp-input", "r3-rp-proposal", "r3-rp-consent", "r3-rp-settlement",
        "r3-rp-recovery", "r3-rp-review", "r3-rp-approval", "r3-rp-readiness-ui", "r3-rp-approval-ui",
        "approval-publication-read", "approval-publication-conflict", "approval-publication-unknown",
        "approval-publication-staging", "approval-publication-recovery", "approval-git-toolbar",
        "approval-git-postcondition", "approval-git-deletion", "approval-git-readback", "approval-git-identity",
        "approval-git-settlement", "approval-prerequisites", "approval-prereq-invalid", "approval-prereq-baseline",
        "approval-prereq-integrity", "approval-prereq-documentation", "approval-package-membership",
        "approval-controlling-proof", "approval-review-supersession", "approval-current-review", "approval-return",
        "approval-signoff-result", "approval-signoff-ambiguous", "approval-unsigned-history", "approval-signed-history"
      ],
      "operationIds": [],
      "criterionProofs": [
        { "acceptanceRef": "GW-FR-211-READINESS-RETURN-CONTINUITY", "targets": [
          {"kind":"GATE","id":"approval-return"}, {"kind":"GATE","id":"approval-unsigned-history"},
          {"kind":"GATE","id":"r3-rp-review"}
        ] },
        { "acceptanceRef": "GW-FR-212-APPROVAL-PURITY-AND-CURRENTNESS", "targets": [
          {"kind":"GATE","id":"approval-publication-read"}, {"kind":"GATE","id":"approval-publication-conflict"},
          {"kind":"GATE","id":"approval-publication-unknown"}, {"kind":"GATE","id":"approval-publication-staging"},
          {"kind":"GATE","id":"approval-publication-recovery"}, {"kind":"GATE","id":"approval-git-toolbar"},
          {"kind":"GATE","id":"approval-git-postcondition"}, {"kind":"GATE","id":"approval-git-deletion"},
          {"kind":"GATE","id":"approval-git-readback"}, {"kind":"GATE","id":"approval-git-identity"},
          {"kind":"GATE","id":"approval-git-settlement"}, {"kind":"GATE","id":"approval-prerequisites"},
          {"kind":"GATE","id":"approval-prereq-invalid"}, {"kind":"GATE","id":"approval-prereq-baseline"},
          {"kind":"GATE","id":"approval-prereq-integrity"}, {"kind":"GATE","id":"approval-prereq-documentation"},
          {"kind":"GATE","id":"approval-package-membership"}, {"kind":"GATE","id":"approval-controlling-proof"},
          {"kind":"GATE","id":"approval-review-supersession"}, {"kind":"GATE","id":"approval-current-review"},
          {"kind":"GATE","id":"approval-return"}, {"kind":"GATE","id":"approval-signoff-result"},
          {"kind":"GATE","id":"approval-signoff-ambiguous"}, {"kind":"GATE","id":"approval-unsigned-history"},
          {"kind":"GATE","id":"approval-signed-history"}, {"kind":"GATE","id":"r3-rp-approval"}
        ] },
        { "acceptanceRef": "GW-FR-222-APPROVAL-REVIEW-HIERARCHY", "targets": [
          {"kind":"GATE","id":"approval-current-review"}, {"kind":"GATE","id":"approval-controlling-proof"},
          {"kind":"GATE","id":"approval-review-supersession"}, {"kind":"GATE","id":"approval-signoff-result"},
          {"kind":"GATE","id":"approval-signoff-ambiguous"}, {"kind":"GATE","id":"approval-signed-history"},
          {"kind":"GATE","id":"approval-unsigned-history"}, {"kind":"GATE","id":"approval-git-toolbar"}
        ] },
        { "acceptanceRef": "GW-FR-062-EXPLICIT-DOCUMENTATION-GIT-SAVE", "targets": [
          {"kind":"GATE","id":"approval-prereq-documentation"}, {"kind":"GATE","id":"approval-git-toolbar"},
          {"kind":"GATE","id":"approval-git-settlement"}, {"kind":"GATE","id":"approval-git-postcondition"},
          {"kind":"GATE","id":"approval-git-deletion"}, {"kind":"GATE","id":"approval-git-readback"}
        ] },
        { "acceptanceRef": "GW-FR-063-DOCUMENTATION-GIT-STATUS", "targets": [
          {"kind":"GATE","id":"approval-prereq-documentation"}, {"kind":"GATE","id":"approval-git-toolbar"},
          {"kind":"GATE","id":"approval-git-settlement"}, {"kind":"GATE","id":"approval-git-postcondition"},
          {"kind":"GATE","id":"approval-git-deletion"}, {"kind":"GATE","id":"approval-git-readback"},
          {"kind":"GATE","id":"approval-git-identity"}
        ] },
        { "acceptanceRef": "GW-FR-071-DOCUMENTATION-GIT-ELIGIBILITY", "targets": [
          {"kind":"GATE","id":"approval-git-toolbar"}, {"kind":"GATE","id":"approval-git-settlement"},
          {"kind":"GATE","id":"approval-git-identity"}, {"kind":"GATE","id":"approval-git-postcondition"}
        ] },
        { "acceptanceRef": "GW-FR-205-MONOTONIC-REACH-HISTORY", "targets": [
          {"kind":"GATE","id":"approval-return"}, {"kind":"GATE","id":"approval-signed-history"},
          {"kind":"GATE","id":"approval-unsigned-history"}, {"kind":"GATE","id":"r3-rp-review"}
        ] },
        { "acceptanceRef": "GW-FR-210-ASYNC-WORKFLOW-CONVERGENCE", "targets": [
          {"kind":"GATE","id":"approval-publication-read"}, {"kind":"GATE","id":"approval-publication-recovery"},
          {"kind":"GATE","id":"approval-publication-conflict"}, {"kind":"GATE","id":"approval-publication-staging"},
          {"kind":"GATE","id":"approval-publication-unknown"}, {"kind":"GATE","id":"approval-current-review"},
          {"kind":"GATE","id":"approval-controlling-proof"}, {"kind":"GATE","id":"approval-return"},
          {"kind":"GATE","id":"approval-unsigned-history"}
        ] }
      ],
      "authorityRefs": [
        "GW-FR-014-SOURCE-FRESHNESS", "GW-FR-017-SOURCE-SIGNOFF-BINDING", "GW-FR-018-SOURCE-CONSUMER-CLOSURE",
        "GW-FR-072-REPOSITORY-LOCAL-GIT-IDENTITY", "GW-FR-206-CURRENT-ATTENTION-PRECEDENCE", "GW-DOC-WORK-LIFECYCLE",
        "GW-DOC-WORKBENCH-UX", "GW-DOC-MARKDOWN-WORKBENCH", "GW-DOC-WORK-ITEM-DOCUMENT-SYSTEM",
        "GW-DOC-LIFECYCLE-CONTEXT", "GW-DOC-TECHNICAL-ARCHITECTURE", "GW-DOC-WORKBENCH-COMPONENT-ARCHITECTURE",
        "GW-DOC-CANONICAL-CONTRACTS", "GW-DOC-SPECIFICATION-STANDARD", "GW-DOC-MINIMUM-CHANGE",
        "GW-DOC-VALIDATION-STANDARD"
      ],
      "concernIds": [
        "core", "shell", "daemon", "ui", "verification"
      ]
    }
  ]
}
```

**Readiness disposition:** P7-01 and P7-02 are complete for GitHub source and CI evidence; P7-03 is complete for committed repository-reference and path membership, **not** for runtime R3/PLAN ArtifactRef closure; P7-04 supplies the concrete unsigned single-task payload and static bindings. The only remaining authorization boundary is independent selection of current R3/PLAN/source/manifest evidence, adjudication of these eight criterion bindings, and actual human sign-off. No local machine, alternative verification runner, new product feature, second task, or AP1–AP8 production change is required to prepare this GitHub package. Installation UAT (B12/A14) remains separate.
