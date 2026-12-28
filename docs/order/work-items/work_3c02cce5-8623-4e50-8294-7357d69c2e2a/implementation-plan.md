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
| **F02 — package error producer** | `computeSignoffPackage` (approval-authority.ts:1188–1345), `rematerializeCommittedApprovalClosure` (1011–1090), criterion validator (1098–1167), task validator (563–646), source observation and closure GET (1442–1461) implement DESIGN §7.2's exact producer-to-existing-code allocation. All required changed paths must be considered before “documentation only”. | No TypeError catch-all to `SIGNOFF_PACKAGE_INVALID`, cloned package validator, new HTTP carrier or fake missing-Git diagnosis from an I/O error. |
| **F03 — duplicate browser orchestration** | WorkItemWorkspace.tsx:431–439/731–738/826–836/942–1017/2571–2640 and SignoffReview.tsx:293–326/501–518 receive the precise DESIGN §7.4 retain/narrow/delete decisions, including removal of both direct `runEventProofReady` and indirect general `workflowMutationsDisabled` sign-off dependence. | Do not delete controlling-effect/Return/history proofs, accept stale placeholders, create an A0–A8 selector or fragment the Workbench without a distinct present responsibility. |
| **F04 — effect-free publication observation** | Current file-write.ts:233–323/367–435 uses sync, cleanup and physical write within its inspection/settlement functions. Extract only the existing stat/open/read/hash/mode/inode/link/custody check for package GET, sharing the same predicates with the guarded writer; patch-scratch preview in proposal-patch.ts must not run during GET. | Neither GET nor new helper may fsync, write, rename, unlink, call writer, create intent, or turn a volatile observation into durable authority. |
| **F05 — Return proof** | Preserve stage-admission.ts:950–1023/1190–1203 and daemon stage-settlement.ts:716–779. For each actually reached target, use DESIGN §7.4's exact decision/sequence/current Run/linked predecessor/reached receipt/effect-drain proof, not package GET or unrelated historical poll success. | Never grant Return from retained rail state, infer reach from stage ordinal, bypass outstanding accepted publication/Save or add a new Return command. |
| **F06 — verification and signed task** | Reuse exact existing individually registered R3 test identities; the table in §6.4 identifies their literal scope and uncovered cases. Before P7 signing, register only missing independently justified selectors after separately authorized exact test work, bind all three current acceptance refs to real proof, then form one current APPROVAL-SIMPLIFICATION task. | No six predetermined tests, missing-gate PASS, executable task fence from this document-only revision or installation UAT inferred from a fixture. |

The original S0–S7 R3 repair and historical §§1–5 are immutable implementation provenance, not tasks to re-execute. The following steps are serial internal checkpoints of **one prospective, unsigned task**, not additional workflow states or separately signed implementation tasks.

### 6.2 Exact implementation checkpoints, boundaries and negative proof

| Step | Existing owner and concrete source transition | Exit/STOP proof |
|---|---|---|
| **AP1 — original physical observation (F01/F04)** | `src/daemon/proposal-publication.ts` consumes the actual current R3 acceptance, proposal and optional original intent. `src/shell/file-write.ts` supplies a read-only reuse of existing target/staging custody predicates, with `src/shell/proposal-patch.ts` touched only if current immutable postimage proof requires a safe shared observation. Classify first-intent, recoverable base/new-target, exact postimage, incompatible mode/foreign staging and unavailable/racing evidence; retain original `reconcilePendingArtifactProposals` guarded effects. | No filesystem/Git-scratch/SQL effect from GET; no false conflict for absent staging or missing pre-intent, no false pending for incompatible custody; original publisher alone settles once after restart/restoration. **STOP** if proof needs new state, mutating observer, duplicate predicate or different writer. |
| **AP2 — package failure allocation (F02)** | `src/daemon/approval-authority.ts` replaces only the exact failing source, publication, material, PLAN/criterion and expected-hash decisions using DESIGN §7.2 and existing P6 codes. Use the existing `documentationGitStatus`/actual required closure for **complete** WorkItem-only versus mixed baseline inspection. Preserve `staleAuthorityFailure`, source diagnostic, `INTERNAL_ERROR`/500 and existing transport `orderCode`; change `server.ts`/`http.ts` only if a proved value is actually dropped. | Positive 409 cause/owner at every proved predicate, correct source/stale precedence, real I/O distinct from missing committed entry, invalid human task distinct from broken stored closure, no GET effects or new response schema. **STOP** at an unclassified producer; do not infer from TypeError message. |
| **AP3 — current package and Review (F03)** | `ui/src/WorkItemWorkspace.tsx` eliminates the direct every-Run sign-off gate, removes the indirect `workflowMutationsDisabled`/generic-current-attention sign-off gate, and retains actual source/Save/adoption/competing-mutation fences in one action-specific decision. `ui/src/useWorkItemObservation.ts` keeps hash-keyed matching non-placeholder closure and retained inspection; `ui/src/SignoffReview.tsx` retains task/scope/document/approver/history rendering and adjacent sign-off, consuming typed prerequisite copy instead of automatic-retry boilerplate. | Current successful package+closure and author input can sign despite **unrelated** Run/QA outage; missing controlling proof/dirty local source/pending publication blocks; changed hash/placeholder cannot sign; no second attention hierarchy or duplicate package validity computation. |
| **AP4 — exact Git and Return continuity (F05)** | Reuse existing `documentationGitStatus`, reviewed `documentation-commit`, source and authority reconciliation. Refresh the package+closure following real correction; offer Git only when its independent status permits it, and not for mixed/out-of-scope paths. In `WorkItemWorkspace.tsx`/actual Return consumer, narrow `reachedHistoryReady`/`returnDisabled`/Return region dependencies only where source proves they require unrelated queries; keep `stageDecisionInputForCurrent`, `deriveReachedStages`, `stageReturnIsAdmitted` and daemon admission. | R3 → reached R1/R2/DESIGN/PLAN, Approval → reached R1/R2/DESIGN/PLAN/R3, or any other admitted earlier owner works on package refusal with required current/linked evidence; unsettled publication, Save, missing relevant receipt and linked predecessor still refuse; unsigned history remains. No new admission API. |
| **AP5 — signed boundary (preservation, not redesign)** | Inspect `signOffWorkItemUnlocked` and original guarded SQLite transaction; make a production correction only if a concrete interleaving proves a defect. On a lost HTTP result, reobserve canonical WorkItem/Approval/tasks rather than resubmit a guessed hash. | Exactly one Approval/task set and unchanged EXECUTION/QA custody; late HEAD/source/material/receipt drift or duplicate sign-off cannot create a second result. Do not add a transaction, scheduler or after-sign-off proof engine. |
| **AP6 — integration and independent proof (F06)** | Review complete diff against DESIGN §7.6; verify existing exact-case assertions and actual missing negative-to-recovery oracles from §6.4 under separate test permission, run admissible focused mechanical/individual gates, then independent P3/P4/P6/F-Pyramid/semantic ownership audit. Attribute affected AWB installation separately. | Real evidence against B10–B12/A01–A14 and no architectural debt added; no test-creation permission implied by this PLAN, omnibus regression, unregistered selector, invented UAT PASS or fabricated native Approval. |

**Dependency order:** AP1 physical read semantics precede AP2 publication-specific typed errors; AP2 precedes AP3 operator rendering; AP4 proves independently admitted corrective actions/Return; AP5 checks original sign-off boundary without presuming it defective; AP6 independently judges the exact integrated behavior. Read-only inspections may be performed in parallel, but implementation produces one audited coherent candidate. An uncovered new semantic owner, endpoint, persistent concept, external dependency or unrelated file is a **STOP → return to its governing DESIGN/P7 owner**, not permission to expand this task.

### 6.3 Minimum source forecast, deletion and preservation

**Expected changed owners:** `src/daemon/approval-authority.ts`, `src/daemon/proposal-publication.ts`, `src/shell/file-write.ts` (effect-free inspection extracted from current effectful physical checks), `ui/src/WorkItemWorkspace.tsx`, and `ui/src/SignoffReview.tsx` only where its existing disabled/review props require adjustment. **Conditional existing consumers only if concrete defect requires:** `src/shell/proposal-patch.ts`, `ui/src/useWorkItemObservation.ts`, `ui/src/ActivityWorkspace.tsx`, `src/core/stage-admission.ts`, `src/core/workflow-observation.ts`, `ui/src/documentation-git.tsx`, `src/daemon/work-item-documentation.ts`, `src/daemon/server.ts`, `ui/src/http.ts`, `src/daemon/coordinator.ts`. No file is automatically authorized solely because it appears here. Reconcile actual scope and `changeSurface` against reviewed evidence before signing.

**Delete/narrow only:** duplicate browser package-validity and A0–A8-like decision logic, all-historical-Run and general workflow/QA sign-off fences without a causal dependency, semantic-error-as-automatic-retry copy, and any parallel physical custody predicate created during extraction. **Retain:** current receipt/owner identity, valid Return history and linked predecessors, source/Save/adoption conflict fences, exact package+closure/hash, unchanged queried-history inspection, original publisher and postimage/repair evidence, single Git action, independent human Return, guarded sign-off, immutable Approval/tasks, EXECUTION/QA/Complete and the historical §§1–5 proof. No new WorkStage/WorkStatus, table, DTO/schema, transport, UI state owner, second publisher, Git operation, scheduler, migration, compatibility path or speculative code clean-up.

A minimal same-layer physical split is permitted only under GW-DOC-TECHNICAL-ARCHITECTURE when the original responsibility/effect boundary requires it, without introducing another semantic owner or behavior. Every modified function has one AP1–AP5 causal justification, a named negative behavior and the retained original invariants; a line-count or module-count budget is not a substitute for cohesion.

### 6.4 Existing verification, exact gaps and criterion preparation (F06)

The current manifest registers `dependency-lock`, `typecheck`, `build` and individual `r3-rp-*` selectors. These are **existing test identities**, not evidence of a new successful run or coverage of any unimplemented §7 correction. Existing literal assertions at the audited baseline establish the following limited coverage:

| Acceptance obligation | Existing exact case (registered where stated) | Unproved current correction — minimum independent oracle |
|---|---|---|
| A01–A03 / B10 publication | `r3-rp-settlement`, `r3-rp-recovery`, `r3-rp-approval` (stage-publication-recovery.test.ts, workflow-r3-signoff-return.test.ts) | Distinguish first intent, absent/new-file base, missing/prefix/complete staging, exact postimage, foreign/mode conflict and read outage on GET; assert no GET effects and original restart recovery exactly once. |
| A04–A06 / B10–B11 Git | `R3-RP-APPROVAL-UI` (workflow-r3-repair-review.test.ts) commits directly through daemon; `WF-J01` (workflow-browser-journey.test.ts) commits through HTTP, not the real UI toolbar. | Exact 409 and human-guided eligible **browser toolbar** review/commit, status blockers and full mixed/other-material differences; no automatic or outside-scope commit; successful current reobservation. |
| A07–A08 / B10 package | `r3-rp-approval` and existing PLAN task/criterion validators; not evidence of five new codes. | Each exact producer code on proved source/stale/document-only/baseline/invalid input, and internal/observation/expected-hash distinctions; assert no Approval/effects on refusal. |
| A09–A10 / B10–B11 current observation | `R3-RP-APPROVAL-UI` and `WORKBENCH-REFRESH` (workflow-browser-journey.test.ts), limited to their literal assertions. | Current exact package+closure signs despite unrelated history/QA failed refresh; missing controlling effect/history still fails closed; placeholder/old hash/indirect generic disable cannot authorize or suppress incorrectly. |
| A11 / GW-FR-211 Return | `WF-J07 R3 and signoff Return controls use the current owner`, `R3-RP-REVIEW`, `WF-J03 browser Return retains chat and exact documents` (workflow-r3-signoff-return.test.ts and workflow-browser-journey.test.ts). | Denied/unavailable package still allows an exact admitted reached Return through UI; each required controlling Run/linked/receipt/effect missing condition refuses; old unsigned history retained. |
| A12–A13 / B11 and GW-FR-222 sign-off/history | `R3-RP-APPROVAL-UI`, `r3-rp-approval`, `WF-J01` through EXECUTION/COMPLETE. | Stale current hash/source/HEAD late drift, duplicate/lost response, signed/unsigned/history selection, actual Review/approver continuity, no extra Approval/tasks. |
| A14 / B12 actual installation | No captured affected-installation package/error/root evidence. | Record the real AWB WorkItem GET status/code, original decision/Run events, source/Git/HEAD/bytes, actual cause and observed recovery; fixture results do not establish this. |

**Criterion assignment for the single future task:** `GW-FR-211-READINESS-RETURN-CONTINUITY` → A11; `GW-FR-212-APPROVAL-PURITY-AND-CURRENTNESS` → A01–A12; `GW-FR-222-APPROVAL-REVIEW-HIERARCHY` → A04/A09/A10/A11/A13. Each must bind to its genuinely sufficient *actual* gate evidence and retained P3/P4/P6 material, not the names of historical tests. A14 is real-installation evidence, separately tracked; it cannot be represented as a synthetic test. Existing individual gate registrations remain intact. New tests or gate selectors are **not predetermined**: compare the literal existing cases to the right-hand gaps and add only those independently necessary under GW-DOC-VALIDATION-STANDARD §6.1 and AGENTS.md's current prompt requirement to name each exact test file and target behavior. This documentation-only request does **not** authorize editing or creating a test, changing `pontivus-order.toml`, or executing a verification campaign.

### 6.5 Signing prerequisites, audit and completion

1. **Documentation and independent design review:** audit P6 §34.5, DESIGN §7.2–7.7 and PLAN §6 together for all F01–F06, mutual exclusivity of pending/conflict/unavailable, exact producer → code → existing action, read-only filesystem inspection, direct/indirect browser gate removals, independent Return, retained signed/history semantics and single-owner FCIS/SoC/DRY. Fix only these documents if a contradiction is proved.
2. **One executable P7 task, later and separately authorized:** after the exact missing cases are independently selected, obtain the separate AGENTS.md permission to author any needed literal-oracle test files; register their exact individual selectors and verify that each file, selector, authority/criterion binding and signed change scope exists and is suitable. **Do not require the new behavioral tests to pass before their production fix exists**; registration and independent proof-sufficiency review are pre-signing checks, while actual successful execution is P8 evidence after implementation. Then replace this prospective prose with precisely one current `APPROVAL-SIMPLIFICATION` `order-tasks` block and audited scope/`changeSurface` for human R3/Approval decision. The completed historical `R3-REPAIR-CLOSURE` JSON is never executable again. **Zero `order-tasks` fences here is intentional**; no stage, independent R3 PASS or test-success verdict is inferred.
3. **Production audit:** only after actual current human authorization, prove changed paths and deletions against AP1–AP5, run only existing applicable permitted exact cases and mechanical gates, examine no-effect and interruption/negative oracles, and require independent architecture and functional correctness judgment. Do not mark unexecuted tests or UAT passed.
4. **Real-installation closure:** independently diagnose the affected Pontivus AWB WorkItem with its original HTTP/Run/Git/material evidence; establish user-visible recovery at that installation before claiming B12/UAT closed.

**Task success is conditional on full B10–B12/A01–A14 preservation and proof without a new state owner, contract, publication writer, browser policy engine, Git mechanism or execution engine.** This plan is a reviewed implementation forecast only; it changes no production, test or manifest source and grants no native sign-off or task execution.
