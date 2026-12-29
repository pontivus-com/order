# Solution design addendum — Requirement registration and Readiness corrections

[Solution design](solution-design.md) · [Requirements](requirements.md) · [Original implementation plan](implementation-plan.md) · Order baseline `b2e7072f`

**CR4 and CR5.** Readiness verifies the deliverable requested by the operator. Describing an operation does not authorize performing it. Given the same approved inputs and resulting documents, ordinary publication and Readiness correction must produce equivalent active bindings, dependencies, coverage and proof obligations. Each path retains its own consent and history.

## Requirement-to-solution map

| Gap | Required outcome | Work |
|---|---|---|
| A downstream task expands the requested outcome | Identify the unsupported action and correct its originating document and dependents | A1–A3 |
| A reviewer demands results from an activity the document only describes | Check the document against its own acceptance criteria and place later evidence at its actual point of use | A2–A4 |
| A requirement is present in a selected project source but unavailable by key | Review and publish an exact binding through either entry point | A1–A2 |
| A plan substitutes prose or a different key for an applicable requirement | Trace the actual key through Requirements, Design, tasks and verification | A2 |
| A valid gate name conceals inadequate proof | Identify what the check observes and when that evidence is due | A2, A4 |
| Updating authority invalidates the package under review | Publish the complete revision against one resulting manifest and recheck affected dependencies | A3 |
| Reassessment could repeat the same omission | Independently inspect persisted results and prove equivalent behavior | A4 |

## Canonical owner/affected boundaries

The scope and evidence changes below are proposed against Order `c6e0128c`. The Work request supplies P2 intent. GW-FR-098-READINESS-AUTHORITY-TOPOLOGY-REVIEW and GW-DOC-LIFECYCLE-CONTEXT govern the independent comparison with R1, R2, DESIGN and PLAN. GW-DOC-WORK-LIFECYCLE owns progression. GW-DOC-CANONICAL-CONTRACTS §§37.4, 38.1 and 40 own executable admission and proof. Adopt the A1 clarification before implementing a change to admission.

GW-FR-096-LIFECYCLE-AUTHORITY-DISPOSITION governs requirement ownership. GW-FR-207-PROPOSAL-AUTHORITY-BOUNDARY governs review. GW-DOC-CANONICAL-CONTRACTS §§10–12 and 37.2 govern the registration exception. This design grants no operational authority.

## Existing capability/reuse, behavior to replace, and necessary new concepts

At the implementation baseline, `stage-prompt.ts` includes the full source in later-stage prompts conditionally on feedback. Its task questions can therefore dominate the original request. Even when the reviewer sees the source, checking the proposed proof before checking the objective can turn an unsupported task into a demand for more permissions. Separately, `validateReadinessEdits` calls `validateTaskDefinitions` even for CLEAR. That applies the executable minimum in `admitSignedTaskBlockForSchema` to a document correction before sign-off.

Reuse the resolved source, R2 disposition ledger, manifest `[refs]`, stage authority declarations, PLAN task block, criterion proofs and proposal publication. Keep the independent source comparison because a key missing from both the ledger and the task block can pass a comparison of those two lists.

Use the existing proposal, intent and receipt. Order prepares the reviewed manifest diff from requested additions and marks dependencies requiring revalidation. The manifest remains the single project registry. No second requirements database, background synchronizer, compatibility reader or new workflow stage.

## Technical requirements/architecture

| Boundary | Responsibility |
|---|---|
| Functional core | Reuse `work-item-source.ts` for structured rows, `governance.ts` for binding eligibility and resolution, `execution.ts` for task/proof membership and `stage-admission.ts` for revision admission. Decide once over canonical values. |
| Daemon | `authority.ts` resolves the proposed package. `stage-settlement.ts` applies the shared checks at proposal and consent. `proposal-publication.ts` coordinates guards, publication and recovery. Both entry points consume the same decisions. |
| Shell | The project manifest reader and guarded writer own exact bytes, minimal TOML insertion, validation, staging and readback. Preserve comments, unrelated settings and file mode. |
| Reviewer and Workbench | The reviewer determines applicability and whether observations prove the intended outcome. Existing previews show every document and registration change. The browser submits the displayed revision identity only. |

Keep dependencies directed toward the canonical core owners under GW-DOC-SYSTEMS-GOVERNANCE-PYRAMID-V1 and GW-DOC-TECHNICAL-ARCHITECTURE. Extend existing functions at their responsibility boundaries. Keep effects out of core and workflow decisions out of the browser.

## Contracts/state/data-flow changes

### 1. Establish scope before checking proof

Supply the exact current Work request from the admitted context once on every R3 turn, including the first review, a linked correction and independent reassessment. Use its existing hash and the durable authority selected for that turn. Prior drafts and chat explain the history. They cannot enlarge the request.

First identify the requested output, permitted effects and explicit exclusions. Trace each proposed task objective, changed path, command and decision to that output through the requirements and design. An operation described in a procedure is evidence of what the document must explain. It becomes an execution obligation only when the controlling request includes that work. Evaluate mixed requests obligation by obligation. Never infer authority from a noun, filename, document type, project, task count or example identifier.

For an unsupported action, cite the conflicting request and the first divergent passage. Correct that passage and every affected downstream reference, task, check and finding in the same revision. Preserve valid procedural detail, prerequisites and stop conditions. Ask in the existing conversation only when the governing intent itself is ambiguous. Do not ask for access or operational settings solely to make an out-of-scope task executable.

### 2. Establish applicability and registration

At R2 and independently at R3, compare the request and selected P3 source contents with the disposition ledger, including requirements absent from the manifest index. Review the actual obligations. An unrelated requirement in the same file stays out of the package. Preserve LOCAL ownership unless reuse as project authority is explicitly proposed and accepted.

For a missing binding, present the exact key, source path, requirement and reason for project reuse. Admit only an unambiguous declaration in a selected project P3 source. For a WorkItem ledger require the exact leading identifier in one requirement cell. Never infer keys from prose, ranges or counts. An addition must correspond to a reviewed declaration in the publishing R2 or an explicit owner used by the consuming R2. A consumer may bind an existing source without editing the originating WorkItem. Resolve a simultaneously edited source against its proposed bytes.

An identical binding has no effect. Reject collisions, ambiguous declarations, out-of-scope sources, removal or remapping of an existing registered owner and unrelated configuration edits. Surface the exact conflict for its owner. Recheck existing bindings when their source changes. Preserve the current treatment of other authority formats and ordinary LOCAL requirements.

### 3. Validate the complete package

Derive applicable keys from the reviewed REFERENCE and DELTA rows. Keep a separate structured row for each owner. Check the DESIGN header and the existing PLAN task references. Where no delivery task remains, check the PLAN authority header instead. Never substitute header mentions for required task bindings in an executable package. Preserve existing LOCAL acceptance rules. At earlier stages validate only the outputs that exist or are being proposed.

| Requested outcome | Evidence required in Readiness | Evidence due later |
|---|---|---|
| Review or correct the documents in this package | Trace every applicable key to explicit DESIGN and PLAN authority references and the relevant text. Check completeness, consistency, feasibility, prerequisites, ordering, expected results, failure handling and verification instructions against the request. | Results of activities that the documents describe are outside this review. |
| Deliver a change, including a separate documentation artifact | Check the real target and its allowed scope. Bind each acceptance obligation to the responsible task and an adequate observable check. Resolve decisions required before delegation. | Collect actual results at the specified execution or verification step. |
| Both | Apply both checks to their respective obligations. Verify that no document-only instruction expands the executable scope. | Only the explicitly delegated work incurs execution obligations. |

The independent reviewer compares source intent to the ledger and checks the substance of each design decision and proof. Mechanical validation enforces declared membership and resolution. A missing applicable row is a finding even if every declared reference resolves. A green generic check cannot stand in for a different outcome.

For an executable task, require its exact `acceptanceRefs` and `criterionProofs`. Use `authorityRefs` for governing inputs. Apply §§38.1 and 40 to the actual task effects, including independent observation of shared mutations. Identify what must be established before sign-off, before a particular action and after it. A missing verification procedure is a current document defect. A result due after the action is not evidence due at authoring.

**Proposed admission boundary.** Keep one parser and the existing version 1 task block. When the entire requested output is the reviewed package and no delivery task remains, retain the procedure in PLAN and represent the absence of delegated work with `tasks: []`. Validate document structure, authority, coverage and dependencies even then. Do not fabricate a task that rewrites its own protected inputs. An empty array never establishes intent. Missing, malformed or contradictory material remains a finding. For a requested delivery, an absent task is a coverage defect. Every nonempty task retains all existing validation.

Keep the nonempty delivery check at executable admission, including READY_FOR_SIGNOFF package validation and final sign-off. A document review can settle with no findings and stay in R3. It confers no execution approval, automatic advancement or new terminal outcome. Preserve the human controls under GW-DOC-WORK-LIFECYCLE. Do not change the WorkItem kind or introduce a second validator, scope flag or workflow.

### 4. Publish and reassess

Show the exact manifest diff beside the affected documents before ordinary acceptance or **Accept findings**. Bind both to one reviewed revision. Restrict the exception to additions under `[refs]` in the selected project manifest. No arbitrary TOML replacement, executable settings, governance file edits or builder permission follows from this exception.

Validate current bases against the original review, then resolve the proposed manifest and all resulting documents together in R1 → R2 → DESIGN → PLAN order. Reuse the same resolution for preview, guarded acceptance and settlement. A binding-only correction has a real manifest change and no document writes. It cannot be classified as CLEAR.

In `repairContexts` compare the prior and resulting closure for each unchanged document. Use GW-DOC-CANONICAL-CONTRACTS §§11.2 and 12 to distinguish reuse, revalidation and a required correction. Surface the result in the preview and receipt.

Guard the manifest, affected source paths and documents in stable order. Recheck all hashes under the guards. Include the manifest change in the existing durable intent and exclude competing writes and approval against pending material across WorkItems. Publish changed documents in dependency order, then the manifest. Keep the set pending until every member is verified. Re-resolve from disk, persist exact snapshots before their dependency edges and settle once with the existing receipt and conformance mechanism. Invalidate affected prior proof under the existing currentness rules, including for other consumers. Never rewrite another WorkItem or transfer previous approval.

After R3 settlement start exactly one independent Readiness review of the stored package. Preserve chat and the current workflow position. Only **Advance** progresses. Ordinary acceptance retains its normal lifecycle transition.

## Decisions/rationale/rejected alternatives

Explicit binding additions distinguish public requirements from private rows in the same file. Automatic promotion of every LOCAL row would change project intent. A separate manifest edit between acceptance and reassessment would change the reviewed context. A second R3 registration path would allow ordinary publication and correction to diverge again.

## Compatibility/preservation

Existing valid bindings need no rewrite. Preserve source intent, protected history, signed material and unrelated projects. Apply GW-DOC-TECHNICAL-ARCHITECTURE §7 if persisted formats change. Any required historical conversion stays outside Order. No bulk conversion or archived WorkItem edits are part of this work.

## Failure behavior

For an unresolved decision or unavailable verification capability, show all findings and the exact missing prerequisite in chat. Withhold incomplete acceptance. After a separately authorized prerequisite changes, refresh the affected inputs in R3, invalidate stale consent and obtain a fresh assessment without replaying earlier stages. If the change alters source intent, stop and report the boundary.

Before publication reject stale or incomplete sets without writes. On interruption recognize only exact recorded bases and postimages, resume missing effects and refuse foreign bytes. Pending effects cannot authorize sign-off. If reassessment fails after settlement, retry the review alone.

## Validation obligations

### Implementation tasks

One integrated change with ordered steps. These tasks extend the [existing plan](implementation-plan.md) and are unsigned. Do not reuse its old execution authorization or add a second executable task block.

| ID | Owner and work | Completion evidence |
|---|---|---|
| A1 | **Contract owner.** Retain the registration rules. Clarify document review versus executable admission at GW-DOC-LIFECYCLE-CONTEXT PLAN/R3 and GW-DOC-CANONICAL-CONTRACTS §§11.2, 37.4. Reconcile the assessment questions with GW-FR-098-READINESS-AUTHORITY-TOPOLOGY-REVIEW. | The same package can be reviewed without granting execution. A taskless delivery cannot pass sign-off. |
| A2 | **Core and reviewer, after A1.** In `stage-prompt.ts` supply the source unconditionally to R3 and order the assessment as scope, coverage, proof and timing. In `execution.ts` share parsing and exact coverage checks. Keep nonempty delivery admission separate. The reviewer judges meaning, the core checks declared facts. | The reviewer identifies scope expansion before requesting privileges. Each required key is accounted for. Missing execution tasks remain findings when delivery is required. |
| A3 | **Daemon, after A2.** In `stage-settlement.ts` and `approval-authority.ts` select the checks by caller responsibility. Use the same document validation for ordinary PLAN review and R3 proposals, consent, settlement and CLEAR. Validate actual tasks fully. Keep executable admission on every delivery approval path. Reuse the existing registration, preview, publication, recovery and reassessment owners. | One decision corrects every affected document and binding. Reopening the package yields the same scope and evidence obligations. No new browser decision or shell effect. |
| A4 | **Coordinator, after A3.** Check compiler-resolved dependency direction, strict types, formatting and lint. Verify the behaviors below under GW-DOC-VALIDATION-STANDARD §6.1 and GW-DOC-AGENT-OPERATING-RULES. Use only Readiness for the live example. | Record observed results separately from pending proof. No upstream rerun, sign-off or external operation. |

### Behavioral checks

1. **Equivalence and scope.** Use unrelated identifiers and a different number of requirements. Include one omitted applicable key, one unrelated row and one private LOCAL row. Compare ordinary publication and R3 correction by resulting manifest, document hashes, resolved dependencies, criterion bindings and currentness. Allow different event identities. Check that only the reviewed binding was added.
2. **Recovery and refusal.** Exercise a changed manifest before consent and interruption between document and manifest publication. Verify refusal without writes in the first case and one complete settlement and review after retry in the second. Foreign bytes must survive untouched.
3. **Proof and reassessment.** Present a valid but ineffective gate. Require the exact deficiency, then provide an adequate authorized binding. Verify that later execution evidence is still due, conversation survives and zero findings leaves the WorkItem in Readiness.
4. **Same subject, different intent.** Review a records-retention procedure whose draft task deletes records. Correct the task and retain the documented steps without requesting deletion rights. With explicit delivery of an automated retention change, reject the same empty task block and demand an adequate proof plan. With both a procedure and a report generator requested, cover both but authorize only the generator. Verify a missing check is caught now and a future run result is never claimed. A taskless package must fail executable admission in every case.

### AWB acceptance example

Use only the current review of `work_f815f6b2-ae39-4e85-b5c8-3bf5c4545001`. Check the seven obligations in the selected source `work_5c07f72f-bc1b-4ab2-8a50-9a571c8d5acc/requirements.md` against the existing mappings. For the observed scope, verify FR-01 through FR-20 resolve individually, including FR-14 through FR-20 by their own keys. Confirm their downstream coverage from persisted material. Leave the source WorkItem untouched.

Attempt 11 received the source and all seven missing keys yet requested operational configuration for `DEV-UPGRADE`. The request at line 18 and Research verdict establish document review. Correct the unsupported executable objective at PLAN lines 147–149 and any earlier scope drift. Keep the upgrade procedure, including when to establish recovery, compare restored state and record final disposition. Verify these instructions are complete. Require no operation declarations, cluster access or execution results for this review. Confirm the registration and scope corrections settle together and reassessment stays in R3. These identifiers and counts belong only to this example.
