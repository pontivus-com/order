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

### 6.1 Confirmed defects, already-satisfied responsibilities and exact disposition

| Finding / source evidence | Required disposition | Not authorized |
|---|---|---|
| ui/src/WorkItemWorkspace.tsx packageConfirmed (~731–738) requires runEventProofReady: every RunEvent query succeeds after mount; unrelated Run failure suppresses sign-off despite daemon exact proof. | Remove this noncausal direct gate **and** SignoffReview's indirect unrelated gating through workflowMutationsDisabled/currentAttention/transportConverging; retain exact current package+closure and actual source/Save/competing effect evidence. | Removing required predecessor/Return/proposal custody or allowing placeholder sign-off. |
| ui/src/WorkItemWorkspace.tsx (~1901–1909) displays generic “Approval package unavailable / Order will retry automatically” for proved semantic failures. | Present canonical typed error and actual prerequisite/action in the existing Review; keep separate transient observation failure. | New UI workflow engine, regex parsing, fabricated auto-recovery. |
| src/daemon/approval-authority.ts:computeSignoffPackage (~1193–1345) already proves exact source, publication, conformance, HEAD, closure, working bytes, tasks and criteria, but many specific TypeErrors fall through HTTP CURRENT_STATE_CONFLICT. | Emit existing P6 §34.5 typed errors at the **actual** predicates, keeping source/stale/operational/internal distinctions and correct mixed-scope Git diagnosis. | Reimplement validation in UI or globally relabel TypeErrors as package invalid. |
| src/daemon/proposal-publication.ts:reconcilePendingArtifactProposals (~932–979) may create the first intent after human acceptance and retains local settlement failures; src/shell/file-write.ts:inspectProposalTemporary and settleProposalFilePublication (~233–435) already prove physical custody but observation cannot distinguish admitted initial intent, recoverable settlement and held conflict. | Safe read-only original-intent custody inspection reusing exact shell predicates; existing coordinator/writer alone retries/settles effects. | Poll-triggered write, retry scheduler, second publisher, persisted error state. |
| src/daemon/work-item-documentation.ts:documentationGitStatus and ui/src/documentation-git.tsx already provide governed paths, blockers, reviewed commit. | Reuse as-is unless evidence proves missing UI guidance/invalidation; prevent document-only advice for mixed/out-of-scope material. | Generic Git commit, automatic commit, second toolbar action. |
| src/core/stage-admission.ts:stageReturnIsAdmitted and daemon stage settlement already enforce human Return; browser uses broad reached-history readiness. | Retain exact controlling predecessor/receipt/reached-stage proof and effect fence; remove only unrelated-history suppression if demonstrated. | New Return semantics or Return dependent on package GET success. |
| src/daemon/approval-authority.ts:signOffWorkItemUnlocked (~1488–1564) re-proves package and stores immutable Approval/tasks in one guarded transaction. | Preserve and verify actual negative/duplicate cases; edit only on a proven remaining race. | New transaction or execution-authority engine. |
| Existing tests r3-rp-approval(-ui), r3-rp-recovery, workflow-browser-journey and Return evidence cover parts of the workflow but do not prove all actual UI corrections. | Compare literal assertions first; add only missing public-boundary oracles under exact test-authoring permission. | Six predetermined new test files/gates or broad requalification campaign. |

**Proved non-defects:** no missing WorkStage/WorkStatus; no need for a new error envelope, new source code for valid changed-source diagnosis, second current-attention hierarchy, Return mechanism, documentation-Git command, signed-task scheduler or general Approval transaction redesign. No refactor merely because the module is large. Remove present duplicate responsibilities and make a smallest same-layer split only if required by GW-DOC-TECHNICAL-ARCHITECTURE cohesion.

### 6.2 One implementation task — ordered steps and stop boundaries

| Step and source owner | Exact implementation change | Required negative evidence and stop condition |
|---|---|---|
| AP1 — authoritative prerequisite producer: src/daemon/approval-authority.ts | Classify exact existing source/Save, pending accepted publication, stale owner, all-path documentation-only vs other baseline differences, invalid human PLAN/R3 inputs and nonsemantic I/O/internal failures. Attach P6 typed orderCode and safe specific message at the failure predicate. Keep successful package/expected-hash closure unchanged. | HTTP 409 for each proved canonical cause, actual transport/500 for unavailable/internal; no GET-side effects; no stale/source precedence regression. A new HTTP carrier or source/validation owner is a STOP to DESIGN. |
| AP2 — physical original-intent proof: src/daemon/proposal-publication.ts, existing shell writer/patch owner only if necessary | Read the original R3 acceptance and proposal; prove admission of its **first** intent when none exists, or inspect the already recorded intent; reuse existing read-only target/staging/mode/postimage/ownership checks. If existing inspection necessarily mixes effects, extract its minimum safe read-only portion within src/shell/file-write.ts and consume the same predicate from the existing publisher and AP1. Preserve existing protected effect path and coordinator reconciliation. | Reproduce accepted-first-intent, recoverable/settling, proved incompatible and unavailable observation; target is not written by GET; no inferred timeout conflict, new intent, duplicate publish or loss of history; external restoration permits one original guarded settlement. STOP if the needed behavior cannot share the existing physical owner without a semantic redesign. |
| AP3 — single Review projection: ui/src/WorkItemWorkspace.tsx; existing useWorkItemObservation.ts and SignoffReview.tsx only as necessary | Replace generic package failure notice with typed producer reason and actual independently admitted existing action. Remove all-RunEvent and noncausal generic-workflow sign-off gates, use action-specific exact package/closure plus real effect/mutation guard, and remove duplicate material validity inference. Preserve current exact non-placeholder package and matching closure, identity-keyed polling, approver input, task/scope/documents and historical selection. Consume existing deriveCurrentAttention rather than implementing A0–A8. | One current package signs only when exact; any old hash/placeholder/source conflict/competing effect does not. Failure and historical inspection coexist; no resetting approver on same identity; no new local state owner. STOP if a proposed new attention category or domain validator appears. |
| AP4 — actual action continuity: existing documentation Git, source/authority reconciliation and Return consumers, conditional | Confirm all governed changed paths and blocker admission for the existing reviewed commit; refresh package/closure following effect. Confirm human Return independent of package GET and unrelated history while exact controlling receipt, reached stage and outstanding effects remain required. Modify a Git, core Return or ActivityWorkspace owner only for a demonstrated admission/UI flaw. | Mixed scope never suggests the wrong commit; no automatic Git; lawful Return works on package refusal, while original pending publication/Save still fences it; historical unsigned material survives. Do not broaden unrelated command semantics. |
| AP5 — sign-off and execution retention: existing signOffWorkItem and signed-task owner, verification-first | Inspect original hash/HEAD/source/working-byte/receipt rechecks and atomic Approval/task/EXECUTION settlement. Preserve unchanged behavior unless one exact interleaving actually violates P6. On lost response, reobserve canonical result rather than blind reissue. | One Approval and immutable task set; stale/duplicate/late drift cannot produce a second result; signed execution still owns delivery. No second transaction/scheduler. |
| AP6 — independent behavioral and architecture audit | Verify B10–B12 and DESIGN §7.7 A01–A14 with existing tests/individual gate identities first; target only gaps, then independent P3/P4/P6 and minimum-change review and real-installation attribution when evidence exists. | No fake passed tests/gates; no broad regression, new fixture framework, production structural scan or UAT closure by inference. |

**Dependency order:** AP1 and AP2 establish trustworthy producer meaning before AP3 consumes it; AP4 confirms actions after AP3's changed observation dependencies; AP5 is inspect-first and runs only a proven regression correction; AP6 judges integrated behavior. AP2 may be investigated alongside AP1, but its effect-free observation contract must be fixed before package failure classification. A contradiction returns to the owning DESIGN/P3/P6 source rather than being resolved by the implementer with another fallback.

### 6.3 Source allocation, deletions and anti-bloat contract

**Primary expected production edits:** src/daemon/approval-authority.ts, src/daemon/proposal-publication.ts, ui/src/WorkItemWorkspace.tsx. **Conditionally necessary, not automatic:** src/shell/file-write.ts (small read-only custody extraction), src/shell/proposal-patch.ts (shared admissible postimage observation), ui/src/useWorkItemObservation.ts / ui/src/SignoffReview.tsx (exact identity and presentation), src/core/workflow-observation.ts (reuse existing attention with minimum corrected input), ui/src/ActivityWorkspace.tsx / src/core/stage-admission.ts (proved Return dependency), ui/src/documentation-git.tsx / src/daemon/work-item-documentation.ts (proved Git presentation), src/daemon/server.ts / ui/src/http.ts (proved transport loss), src/daemon/coordinator.ts (proved existing recovery dispatch defect). No change is authorized merely by inclusion in this forecast. Source or manifest changes outside these existing owners are not inferred from this plan.

**Explicitly unchanged:** WorkItem stage/status, SQLite schema, Run/Event/Approval/ArtifactRef data contracts, source and authority owners, original guarded publication writer and retry loop, documentation-commit endpoint, signed transaction/tasks/execution/QA, original R3 repair, historical Artifacts/decisions, accepted product capabilities and external dependencies. No source migration, new service/DTO/state/category, effectful GET, duplicate command, compatibility branch, repeated full-history sign-off check or opportunistic UI decomposition.

**Mandatory deletions:** superseded A0–A8 runtime interpretation if attempted; noncausal direct and indirect all-Run/generic-workflow sign-off gates; generic automatic-retry copy for proved prerequisites; duplicate browser package-validity determinations and any duplicated physical predicate introduced by the correction. Keep source-/Run-specific checks when they are causally necessary for their own independent action; do not “delete all history”.

**Change-budget rule:** each modified function/file must be justified by AP1–AP5's observed first failing boundary, not by stylistic cleanup. If an existing module would acquire a second current responsibility, perform the smallest architecture-preserving same-layer split while preserving its original owner and type/effect boundary. Compare the actual combined diff, check dependency direction and exclude unlisted files unless the proven task/architecture owner authorizes them.

### 6.4 Minimum sufficient verification allocation

Existing manifest entries dependency-lock, typecheck, build and r3-rp-input/proposal/consent/settlement/recovery/review/approval/readiness-ui/approval-ui remain **existing** gates, not new proof by their names. Existing test/workflow evidence must be inspected by actual literal assertion and successful run identity; no new gate or test may be claimed registered or passed. Reuse existing tests before introducing new allocations.

| A01–A14 / functional target | Existing file and proof to retain | Actual additional proof to obtain only if absent |
|---|---|---|
| A01–A03 publication / B10 | tests/stage-publication-recovery.test.ts; tests/workflow-r3-signoff-return.test.ts | Accepted-first-intent/live/interrupt/restart/held base-mode-staging classification and same original recovery; read-only GET and truthful held guidance. |
| A04–A06 Git and baseline / B10–B11 | tests/workflow-r3-repair-review.test.ts (direct daemon commit); tests/workflow-browser-journey.test.ts (HTTP commit) | Browser-visible exact document-only prerequisite, admitted reviewed Git toolbar, blockers, mixed material never falsely committed, refreshed package. |
| A07–A08 package authority / B10 | tests/workflow-r3-signoff-return.test.ts and existing signed parser/criterion cases | Correct typed stale/source/internal vs invalid human PLAN/criteria/ref and no false Approval; mixed scope and source drift precedence. |
| A09–A10 observations / B10–B11 | tests/workflow-browser-journey.test.ts refresh cases; existing exact package UI test | Successful current package with unrelated historical Run/QA query outage and no indirect workflowMutationsDisabled suppression; controlling receipt failure still closes admission; old/placeholder closure never signs. |
| A11 Return / GW-FR-211 | tests/workflow-r3-signoff-return.test.ts Return; tests/workflow-browser-journey.test.ts Return | Browser Return on denied/unavailable package, exact effect fence and retained unsigned history; no all-history prerequisite unrelated to target. |
| A12–A13 sign-off/history / B11, GW-FR-222 | tests/workflow-r3-repair-review.test.ts Approval UI; tests/workflow-browser-journey.test.ts end-to-end | Late HEAD/source drift, duplicate/lost response if not already covered, same-identity UI review, signed/unsigned historical selection. |
| A14 actual incident / B12 | No installation result currently available | Actual AWB WorkItem work_f815f6b2-ae39-4e85-b5c8-3bf5c4545001 GET/error, decisions/events, documentation status, HEAD/bytes and observed correction; never substitute fixture UAT. |

Use **existing files/individual selector identities** for each newly proven gap where authorized and practical; do not impose six new files, an omnibus suite or a line-count-based artificial verification framework. AGENTS.md §Engineering and targeted testing prohibits test creation/editing unless the **current user prompt names the exact test file and target behavior**. This PLAN does **not** authorize test edits. Before native task signing, establish literal uncovered cases and separately authorized exact tests, register only their required individual manifest selectors, bind each current acceptanceRef to adequate real proof and independently review the sole current P7 task. Until then **zero executable order-tasks fences is intentional**; no guessed prospective JSON constitutes executable authority.

### 6.5 Documentation and completion gates

1. **Documentation review:** compare this §6 with DESIGN §7, the canonical GW-FR-211/212/222, GW-DOC-WORK-LIFECYCLE, GW-DOC-TECHNICAL-ARCHITECTURE, GW-DOC-CANONICAL-CONTRACTS §34.5, GW-DOC-MINIMUM-CHANGE and actual owning functions. Preserve original R3 repair, independent human decisions, exact publication custody, reviewed Git, package hash/closure, Return, immutable history and signed execution. Confirm that no new state, competing attention hierarchy, DTO, effect writer or missing negative path is introduced.
2. **Native task preparation (future separate authorization):** resolve the remaining real proof/selector registrations, create exactly one scoped APPROVAL-SIMPLIFICATION order-tasks block in this PLAN (not §5 history), independently review its criterion bindings and obtain actual current human R3/Approval decisions before production execution. No blanket new test allocation.
3. **Implementation closure (not yet performed):** inspect complete source diff against AP1–AP5, exercise only exact affected authorized cases and existing fast mechanical gates, establish correct refusal/recovery/Return/sign-off/historical behavior, and conduct independent architecture/semantic review. An unrun or unregistered gate remains unverified.
4. **Installation-specific UAT:** attribute and reproduce the actual AWB package failure from its own HTTP/Run/Git/material evidence. It is a separate unclosed condition even if generic behavior is proven in fixtures.

The prospective task is complete **only** when the minimum necessary implementation removes the duplicated browser orchestration, makes existing physical and package errors truthful/actionable, preserves every needed effect/command/history boundary, and independently proves B10–B12 without new competing architecture. This document records the solution and implementation forecast; it neither commits production code nor grants signed execution.
