# Solution design addendum — Requirement registration and Readiness corrections

[Solution design](solution-design.md) · [Requirements](requirements.md) · [Original implementation plan](implementation-plan.md) · Order baseline `b2e7072f`

**Proposed extension to CR4 and CR5.** Given the same approved inputs and resulting documents, ordinary publication and Readiness correction must produce equivalent active requirement bindings, dependencies, task coverage and proof obligations. Each path retains its own consent and history. The original design remains in force outside the changes below.

## Requirement-to-solution map

| Gap | Required outcome | Work |
|---|---|---|
| A requirement is present in a selected project source but unavailable by key | Review and publish an exact binding through either entry point | A1–A2 |
| A plan substitutes prose or a different key for an applicable requirement | Trace the actual key through Requirements, Design, tasks and verification | A2 |
| A valid gate name conceals inadequate proof | Identify what the check observes and when that evidence is due | A2, A4 |
| Updating authority invalidates the package under review | Publish the complete revision against one resulting manifest and recheck affected dependencies | A3 |
| Reassessment could repeat the same omission | Independently inspect persisted results and prove equivalent behavior | A4 |

## Canonical owner/affected boundaries

AWB commit `904c693bf` bound 13 keys to a WorkItem Requirements document selected as project P3. Commit `101622bdc` added seven LOCAL rows to that source without adding bindings. The consuming WorkItem used prose to group them under existing references. Its eighth Readiness attempt persisted all four document outputs, dependencies and conformance records. The missing bindings predated that repair.

GW-FR-096-LIFECYCLE-AUTHORITY-DISPOSITION governs requirement ownership. A LOCAL row belongs to its WorkItem. Selecting the file as a project source does not confer project authority on every row. GW-DOC-CANONICAL-CONTRACTS §§11.2 and 37.2 currently exclude manifest edits from this action. **A1 must change the owning rules first.** This addendum grants no authority to write a manifest, operate infrastructure or change a signed package.

## Existing capability/reuse, behavior to replace, and necessary new concepts

Reuse the R2 disposition ledger, manifest `[refs]`, stage authority declarations, PLAN task block, criterion proofs and proposal publication. Today the resolver checks supplied keys and the proof validator checks supplied criteria. Neither can identify a requirement omitted from both lists. Replace reliance on those checks alone with an independent applicability review followed by exact checks on the selected keys.

The only additional proposal material is an optional, reviewed set of **missing key-to-source bindings** with the manifest base hash, source hashes and resulting manifest hash. Use the existing proposal, intent and receipt. The manifest remains the single project registry. No second requirements database, background synchronizer, compatibility reader or new workflow stage.

## Technical requirements/architecture

| Boundary | Responsibility |
|---|---|
| Functional core | Reuse `work-item-source.ts` for structured rows, `governance.ts` for binding eligibility and resolution, `execution.ts` for task/proof membership and `stage-admission.ts` for revision admission. Decide once over canonical values. |
| Daemon | `authority.ts` resolves the proposed package. `stage-settlement.ts` applies the shared checks at proposal and consent. `proposal-publication.ts` coordinates guards, publication and recovery. Both entry points consume the same decisions. |
| Shell | The project manifest reader and guarded writer own exact bytes, minimal TOML insertion, validation, staging and readback. Preserve comments, unrelated settings and file mode. |
| Reviewer and Workbench | The reviewer determines applicability and whether observations prove the intended outcome. Existing previews show every document and registration change. The browser submits the displayed revision identity only. |

Keep dependencies directed toward the canonical core owners under GW-DOC-SYSTEMS-GOVERNANCE-PYRAMID-V1 and GW-DOC-TECHNICAL-ARCHITECTURE. Extend existing functions at their responsibility boundaries. Keep effects out of core and workflow decisions out of the browser.

## Contracts/state/data-flow changes

### 1. Establish applicability and registration

At R2 and independently at R3, compare the request and selected P3 source contents with the disposition ledger, including requirements absent from the manifest index. Review the actual obligations. An unrelated requirement in the same file stays out of the package. Preserve LOCAL ownership unless reuse as project authority is explicitly proposed and accepted.

For a missing binding, present the exact key, source path, requirement and reason for project reuse. Admit only an unambiguous declaration in a selected project P3 source. For a WorkItem ledger require the exact leading identifier in one requirement cell. Never infer keys from prose, ranges or counts. An addition must correspond to a reviewed declaration in the publishing R2 or an explicit owner used by the consuming R2. A consumer may bind an existing source without editing the originating WorkItem. Resolve a simultaneously edited source against its proposed bytes.

An identical binding has no effect. Reject collisions, ambiguous declarations, out-of-scope sources, removal or remapping of an existing registered owner and unrelated configuration edits. Surface the exact conflict for its owner. Recheck existing bindings when their source changes. Preserve the current treatment of other authority formats and ordinary LOCAL requirements.

### 2. Validate the complete package

Derive the required project keys from the reviewed applicable REFERENCE and DELTA rows. Give each applicable owner its own structured row even when several serve one local outcome. Check the Design's explicit authority references and the union of relevant PLAN task references against those keys. Require each acceptance obligation in the responsible task's `acceptanceRefs` with its own `criterionProofs` entry. Authority-only references stay in `authorityRefs`. A shared check may support several criteria when it observes each outcome. Preserve existing LOCAL acceptance rules. At earlier stages validate only the outputs that exist or are being proposed.

The independent reviewer compares source intent to the ledger and checks the substance of each design decision and proof. Mechanical validation enforces declared membership and resolution. A missing applicable row is a finding even if every declared reference resolves. A green generic check cannot stand in for a different outcome.

Apply GW-DOC-CANONICAL-CONTRACTS §§38.1 and 40. At Readiness require feasible, authorized verification and any human decision due before autonomous delivery. Collect execution results at their owning stage. Where a task uses a shared mutation, bind its declared effect and distinct signed read-only observer in the same task. Bind proof to the observer. A document review alone requires no infrastructure operation. Never manufacture commands, evidence or authority to clear a finding.

### 3. Publish and reassess

Show the exact manifest diff beside the affected documents before ordinary acceptance or **Accept findings**. Bind both to one reviewed revision. Restrict the exception to additions under `[refs]` in the selected project manifest. No arbitrary TOML replacement, executable settings, governance file edits or builder permission follows from this exception.

Validate current bases against the original review, then resolve the proposed manifest and all resulting documents together in R1 → R2 → DESIGN → PLAN order. Reuse the same resolution for preview, guarded acceptance and settlement. A binding-only correction has a real manifest change and no document writes. It cannot be classified as CLEAR.

For each unchanged document keep the original output when its dependency closure is identical. When the closure changes, validate the same bytes against the new inputs. If valid, record a fresh ArtifactRef with its own edges and receipt-bound conformance, retaining the original artifact and proof. Distinguish this revalidation from a file write in the preview and receipt. If invalid, require a revised set before any write. This replaces the unconditional demand for a content edit on a changed repair context in `repairContexts`.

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
| A1 | **Contract owner.** Apply the narrow registration permission to GW-FR-096-LIFECYCLE-AUTHORITY-DISPOSITION, GW-FR-207-PROPOSAL-AUTHORITY-BOUNDARY, GW-DOC-LIFECYCLE-CONTEXT and GW-DOC-CANONICAL-CONTRACTS §§10–12, 37. Specify the proposal, manifest membership, retained evidence and currentness of unchanged dependents. Align the existing CR4–CR5 design and plan before signing. | Both actions permit the same explicit additions. General configuration, operation definitions and signed material remain protected. |
| A2 | **Core and reviewer, after A1.** Extend the existing typed contracts, ledger reader, authority and task validators. Apply the same checks during ordinary processing and R3, including CLEAR. Update reviewer instructions for applicability, evidence timing and proof adequacy. | An omitted applicable key, prose alias, conflicting owner or ineffective proof remains visible. Unrelated rows and legitimate LOCAL requirements cause no registration. |
| A3 | **Daemon, shell and Workbench, after A2.** Integrate the proposed manifest into both publication paths, preview, consent, dependency resolution, guarded recovery and independent reassessment. Remove any competing validation logic. | One accepted revision produces equivalent current state through either path, survives interrupted publication and rejects stale consent. |
| A4 | **Coordinator, after A3.** Check compiler-resolved dependency direction, strict types, formatting and lint. Verify the behaviors below under GW-DOC-VALIDATION-STANDARD §6.1 and GW-DOC-AGENT-OPERATING-RULES. Resolve AWB prerequisites through their existing owners and verify only Readiness in the live example. | Record observed results and outstanding prerequisites separately. No upstream rerun, sign-off or infrastructure execution. |

### Behavioral checks

1. **Equivalence and scope.** Use unrelated identifiers and a different number of requirements. Include one omitted applicable key, one unrelated row and one private LOCAL row. Compare ordinary publication and R3 correction by resulting manifest, document hashes, resolved dependencies, criterion bindings and currentness. Allow different event identities. Check that only the reviewed binding was added.
2. **Recovery and refusal.** Exercise a changed manifest before consent and interruption between document and manifest publication. Verify refusal without writes in the first case and one complete settlement and review after retry in the second. Foreign bytes must survive untouched.
3. **Proof and reassessment.** Present a valid but ineffective gate. Require the exact deficiency, then provide an adequate authorized binding. Verify that later execution evidence is still due, conversation survives and zero findings leaves the WorkItem in Readiness.

### AWB acceptance example

Use only the current review of `work_f815f6b2-ae39-4e85-b5c8-3bf5c4545001`. Check the seven obligations in the selected source `work_5c07f72f-bc1b-4ab2-8a50-9a571c8d5acc/requirements.md` against the existing mappings. For the observed scope, verify FR-01 through FR-20 resolve individually, including FR-14 through FR-20 by their own keys. Confirm their downstream coverage from persisted material. Leave the source WorkItem untouched.

Separately compare the development-only review request with the proposed upgrade task. For review-only work correct any excess execution scope. For genuinely authorized future operations identify the exact missing observer, recovery, restoration and human decision requirements. Have the project owner supply any necessary operation declarations through project configuration before a fresh review. Verify their adequacy without running them. Keep unresolved obligations visible. Registration alone cannot close this finding.
