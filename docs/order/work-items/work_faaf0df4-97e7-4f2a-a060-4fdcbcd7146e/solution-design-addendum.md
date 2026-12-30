# Solution design addendum — Requirement registration and Readiness corrections

[Solution design](solution-design.md) · [Requirements](requirements.md) · [Chapter 5 tasks](implementation-plan.md#readiness-refactoring) · Chapter 5 baseline `f4d69931` · Chapter 6 baseline `79700051`

**CR4, CR5 and CR8.** Readiness verifies the deliverable requested by the operator. Describing an operation does not authorize performing it. Given the same approved inputs and resulting documents, ordinary publication and Readiness correction must produce equivalent active bindings, dependencies, coverage and proof obligations. Each path retains its own consent and history. CR8 covers the affected retained events.

## Requirement-to-solution map

| Gap | Required outcome | Work |
|---|---|---|
| G1 · Intent | Does the package describe what was requested? Trace the first divergence and its consequences. | A1 |
| G2 · Coverage | Do Requirements, Design and PLAN cover every applicable obligation, including omissions from Requirements? | A2 |
| G3 · Sufficiency | Is the outcome sufficiently specified? Distinguish a missing decision or check from results due later. | A1 |
| G4 · Correction | Does the proposed package address the findings as a whole? Recheck the persisted result. | A3 |
| CR8 · Continuity | Can the current reader reopen converted requests and proposals with original evidence and links intact? | A1, A4 |
| G5 · Evidence | Can an independent reviewer detect the original error and any remaining error without being given the answer? | A4 |
| G6 · Response integrity | Can Order recover the exact documents and verify their proposed targets against the captured request? | [Chapter 6](#6-readiness-response-encoding) |

## Canonical owner/affected boundaries

The Work request supplies P2 intent. GW-FR-098-READINESS-AUTHORITY-TOPOLOGY-REVIEW and GW-DOC-LIFECYCLE-CONTEXT govern the independent comparison with R1, R2, DESIGN and PLAN. GW-DOC-WORK-LIFECYCLE owns progression. GW-DOC-CANONICAL-CONTRACTS §§11.2, 37.4, 38.1 and 40 own document validation, executable admission and proof.

GW-FR-096-LIFECYCLE-AUTHORITY-DISPOSITION governs requirement ownership. GW-FR-207-PROPOSAL-AUTHORITY-BOUNDARY governs review. GW-DOC-CANONICAL-CONTRACTS §§10–12 and 37.2 govern the registration exception. This design grants no operational authority.

## Existing capability/reuse, behavior to replace, and necessary new concepts

Order already supplies the Work request, checks the current document package and permits a taskless document review. The reviewer can label the whole request as delegated and then use its own label to justify an operational task. A second question label can also bypass the task check. Checking more combinations of these labels would leave the same error possible.

Use one review for initial assessment, conversational revision and fresh reassessment. Compare intent, coverage and sufficiency in that order. A complete assessment produces FINDINGS or CLEAR. Missing information uses the existing required-input interaction. An explanation preserves the revision. A material change replaces the entire revision. Review of a procedure, delivery and mixed requests differ only in the obligations under review.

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

Supply the exact current Work request from the admitted context once at R2, DESIGN, PLAN and on every R3 turn, including the first review, a linked correction and independent reassessment. Use its existing hash and the durable authority selected for that turn. Prior drafts and chat explain the history. They cannot enlarge the request.

First identify the requested output, permitted effects and explicit exclusions. Trace each proposed task objective, changed path, command and decision to that output through the requirements and design. An operation described in a procedure is evidence of what the document must explain. It becomes an execution obligation only when the controlling request includes that work. Evaluate mixed requests obligation by obligation. Never infer authority from a noun, filename, document type, project, task count or example identifier.

For an unsupported action, cite the conflicting request and the first divergent passage. Correct that passage and every affected downstream reference, task, check and finding in the same revision. Preserve valid procedural detail, prerequisites and stop conditions. A request for execution prerequisites must trace to a requested effect through the current PLAN, even on a turn without a proposal.

Use the source's requested outcome and exclusions to challenge the R2 interpretation before relying on any task. For Defect use expected behavior and behavior to preserve. If the source is clear and the draft conflicts, report a correction. If the source itself is ambiguous, ask for the missing distinction. A decision outside execution must identify the governing requirement and the choice that prevents completing the document now. A request for permission to perform a future step cannot resolve a defect in its description.

Apply GW-DOC-CANONICAL-CONTRACTS §§10–11.2 and 37.3 on first response, any §25 follow-up and reassessment. Reuse the admitted source and actual PLAN instead of asking the provider to reconstruct both as a second scope model.

Use the proposal's existing rationale or the review's authority section to cite the requested effect for each real task. Check the task's actual requirement and proof references through the existing PLAN validator. Core can verify currency, identity and membership. The reviewer must compare the cited outcome and exclusions with the effects, including the case where all references resolve but the objective is wrong.

Use the existing input category for a missing fact, evidence or governing decision. The question must explain what is missing and why it matters now. Keep the existing task reference only for a prerequisite of delegated execution. Resolve it against the current PLAN before waiting. Unknown tasks and prerequisites against an empty PLAN fail. A well-formed question can still be wrong. Challenge the need for the operation against the request in the same review, including when it is phrased as a decision.

### 2. Establish applicability and registration

At R2 and independently at R3, compare selected declarations with both the ledger and the manifest. At first drafting, absence or the exact untouched R2 template means no dispositions yet. A populated but invalid ledger needs correction and cannot pass as empty. A missing required document at R3 is a finding. Keep the existing selection and declaration rules. Ordinary Markdown headings are candidates only where they satisfy the existing authority rules. Generic headings, unrelated requirements and private LOCAL rows do not become project requirements by discovery.

For a missing binding, present the exact key, source path, requirement and reason for project reuse. Admit only an unambiguous declaration in a selected project P3 source. For a WorkItem ledger require the exact leading identifier in one requirement cell. Never infer keys from prose, ranges or counts. An addition must correspond to a reviewed declaration in the publishing R2 or an explicit owner used by the consuming R2. A consumer may bind an existing source without editing the originating WorkItem. Resolve a simultaneously edited source against its proposed bytes.

An identical binding has no effect. Reject collisions, ambiguous declarations, out-of-scope sources, removal or remapping of an existing registered owner and unrelated configuration edits. Surface the exact conflict for its owner. Recheck existing bindings when their source changes. Preserve the current treatment of other authority formats and ordinary LOCAL requirements.

### 3. Validate the complete package

Compare the selected P3 declarations with R2 before relying on its rows. An applicable owner can already have a manifest binding and still be absent from R2. Include that omission in the correction without attempting another registration. For an inapplicable declaration give the reason in the existing authority review. Preserve LOCAL ownership. Use the corrected REFERENCE and DELTA rows for the existing DESIGN and PLAN checks. At earlier stages validate only the outputs that exist or are being proposed.

| Requested outcome | Evidence required in Readiness | Evidence due later |
|---|---|---|
| Review or correct the documents in this package | Trace every applicable key to explicit DESIGN and PLAN authority references and the relevant text. Check completeness, consistency, feasibility, prerequisites, ordering, expected results, failure handling and verification instructions against the request. | Results of activities that the documents describe are outside this review. |
| Deliver a change, including a separate documentation artifact | Check the real target and its allowed scope. Bind each acceptance obligation to the responsible task and an adequate observable check. Resolve decisions required before delegation. | Collect actual results at the specified execution or verification step. |
| Both | Apply both checks to their respective obligations. Verify that no document-only instruction expands the executable scope. | Only the explicitly delegated work incurs execution obligations. |

The independent reviewer compares source intent to the ledger and checks the substance of each design decision and proof. Mechanical validation enforces declared membership and resolution. A missing applicable row is a finding even if every declared reference resolves. A green generic check cannot stand in for a different outcome.

For an executable task, require its exact `acceptanceRefs` and `criterionProofs`. Use `authorityRefs` for governing inputs. Apply §§38.1 and 40 to the actual task effects, including independent observation of shared mutations. Identify what must be established before sign-off, before a particular action and after it. A missing verification procedure is a current document defect. A result due after the action is not evidence due at authoring.

**Admission boundary.** Select §37.4 document validation for ordinary PLAN review and R3 corrections, including CLEAR. Retain the procedure in PLAN when `tasks: []` records no delegated work. Keep executable admission at READY_FOR_SIGNOFF package validation and final sign-off. Reuse the same parser without a scope flag, new workflow or change of WorkItem kind.

### 4. Publish and reassess

Show the exact manifest diff beside the affected documents before ordinary acceptance or **Accept findings**. Bind both to one reviewed revision. Restrict the exception to additions under `[refs]` in the selected project manifest. No arbitrary TOML replacement, executable settings, governance file edits or builder permission follows from this exception.

Validate current bases against the original review, then resolve the proposed manifest and all resulting documents together in R1 → R2 → DESIGN → PLAN order. Reuse the same resolution for preview, guarded acceptance and settlement. A binding-only correction has a real manifest change and no document writes. It cannot be classified as CLEAR.

Guard the manifest, affected source paths and documents in stable order. Recheck all hashes under the guards. Include the manifest change in the existing durable intent and exclude competing writes and approval against pending material across WorkItems. Publish changed documents in dependency order, then the manifest. Keep the set pending until every member is verified. Re-resolve from disk, persist exact snapshots before their dependency edges and settle once with the existing receipt and conformance mechanism. Invalidate affected prior proof under the existing currentness rules, including for other consumers. Never rewrite another WorkItem or transfer previous approval.

After settlement repeat the same three questions once against the stored package in a fresh R3 session. Preserve the conversation for the operator while excluding previous conclusions from the reviewer input. A receipt proves publication. Remaining or new discrepancies produce a fresh set. A missing or failed assessment cannot mean CLEAR. Only **Advance** progresses. Ordinary acceptance retains its normal lifecycle transition.

### 5. Deterministic Readiness refactoring

At baseline the reviewer requested registration for seven keys despite receiving both missing-row and missing-binding flags for each. It also described a PLAN defect while offering no document changes. Order correctly refused the first invalid binding. The refactoring must expose the complete actionable discrepancy before consent, even when the response has valid JSON.

**Decision boundary.** Identical admitted source, authority, document bases, manifest, revision and interaction state must yield identical mechanical decisions regardless of subject or chat wording. A pending question, active turn, changed head or stale input suspends acceptance under GW-DOC-CANONICAL-CONTRACTS §11.2. The Workbench also withholds submission while instructions are unsent under GW-DOC-WORKBENCH-UX. An explanation alone preserves the revision. Recheck eligibility when the turn settles. R3 can propose and, with consent, publish documentation and eligible bindings. It cannot execute a described operation. The reviewer judges meaning, applicability and proof quality under §3.

**One comparison.** In core, reuse the declaration and owner resolution behind `requirementGaps` for both the prompt and `requireEligibleRegistration`. Compute missing facts against the base, then run the same comparison on the combined proposed bytes. For an applicable external owner the required changes are:

| R2 owner row | Correct manifest binding | Required change |
|---|---|---|
| Present | Present | None for this key |
| Missing | Present | Add the row only |
| Present | Missing | Add the binding only |
| Missing | Missing | Supply both in the same revision |

Apply §2 first. Discovery alone does not establish applicability. The reviewer must account for omitted applicable declarations even when neither row nor binding exists. Every resulting external REFERENCE or DELTA needs a valid binding. Every requested external binding needs a resulting row. A publishing ledger's own declaration needs no self-reference. Recheck DESIGN and PLAN against the resulting ledger. Report independent failures together by owner and key. Suppress downstream conclusions that depend on malformed inputs.

Use GW-DOC-CANONICAL-CONTRACTS §11.2 to carry the required owners and registrations through automatic correction. Derive these checks from the captured comparison inputs without a second registry. If applicability itself must change, return to ordinary review.

**One proposed package.** In the daemon prepare the manifest once, then pass the same proposed bytes and resolved authority to `validateReadinessEdits`. Remove repeated registration reads and checks within that admission. In `repairContexts` compare each owner's previous and proposed dependencies in canonical order. Reuse unchanged bytes with identical dependencies. Revalidate unchanged bytes against changed dependencies and include them in the preview and receipt only when required. If they fail, require a replacement. Only changed bytes are written. Stage position or a manifest addition alone cannot determine which dependents changed. Recompute under consent guards and from settled bytes to detect drift.

**One correction set.** Keep the §11.1 range and unique-section guard. An owner name alone would let an edit to an unrelated section pass while the cited section stayed unchanged. Derive distinct owners from existing citations and mechanically established gaps. Require a changed replacement for each affected document, combining shared targets once. For omissions check the resulting declarations and references without inventing positions. Revalidation and manifest additions cannot satisfy a required document edit. Permit registration alone only with a real addition, no required document changes and a valid resulting package. CLEAR requires a valid current package and no corrections. The reviewer must still detect ineffective edits inside a changed section, moved or repeated text and undeclared defects. Preserve whole-set consent without per-finding records.

**Bounded recovery.** Feed the combined validation result into GW-DOC-CANONICAL-CONTRACTS §25 after complete batch admission and before offering the revision. The daemon uses §§10, 21 and 34.6 for capture and interruption. The shell uses §26 and GW-DOC-OPENCODE-INTEGRATION-V1 §§6–9 for permissions, request identity and completion. Return the full replacement to the same package validator. Expose an unresolved failure in R3 without changing the conversation, publishing documents or advancing. Publication recovery and independent reassessment remain separate.

### 6. Readiness response encoding

**Scope and authority.** This proposal covers only STAGE turns in R3, including conversation, reassessment and both existing follow-up kinds. Before implementation amend GW-DOC-CANONICAL-CONTRACTS §25 for encoding, reconstruction and failure selection, align §37.2 with the provider's key and source selection and keep §§10–11.2 authoritative for the reconstructed values. Amend GW-DOC-OPENCODE-INTEGRATION-V1 §9 for rendering and decoding. Until then the JSON-array-only contract applies. Other stages and roles keep their current wire format and admission rules.

In AWB attempts 16 and 17 all five document strings decoded individually. One reply had trailing tool markup. The other put registration inside the edit list. Both formatting retries repeated the original bytes. Keep the short decisions together and finish their structure before any document body. This reduces nesting across long text. It cannot guarantee a well-formed response or a substantively correct review.

#### One response with exact boundaries

Use the existing completed assistant text, joined without inserted separators. The first line is a compact JSON array projected from the permitted events below. Follow it with zero or more complete UTF-8 documents and a mandatory end marker. Order renders the exact markers in the request. For each submission let `T` be the first 32 lowercase hex digits after `msg_` in its existing deterministic prompt ID. The marker is a delimiter only. Session, trigger and submission evidence still establish identity.

~~~text
response = header *( LF marker LF body ) LF "@@" T " END"
marker   = "@@" T " " owner
owner    = "R3" / "R1" / "R2" / "DESIGN" / "PLAN"
~~~

Quoted strings are case-sensitive ASCII. LF is one byte. End immediately after `END`. Scan only at line starts. Reserve lines beginning with the exact `@@T` prefix for this request. Require the expected labels once, in order, with no other reserved lines. Reject collisions, malformed markers, missing boundaries and trailing bytes. Strip only the framing LF on each side of a marker. A body ending in LF therefore has two LFs before its next marker. Preserve every other byte, including CRLF, indentation, code fences, embedded JSON and the absence of a final newline. Never trim, infer sections from Markdown, extract a plausible substring or strip tool markup from R3. A formatting retry has its own token.

#### Who supplies each value

Derive the header schema and decoder together from the admitted STAGE projection in `core/provider-contract.ts`. Select R3 from `stageCompletion.stage` before dispatch. Preserve the original event order, tag and required fields except for the substitutions below. Apply them to both required and allowed properties, including nested fields. Keep the canonical event schema for the assembled result. Never emit the full event schema alongside the header schema or store the header as a second proposal.

| Reviewer supplies | Order supplies |
|---|---|
| For an assessment, the proposal tag, rationale, `assessment.result` and `assessment.edits` as an ordered array of owner names. Supply the R3 body first, then one body per named owner in R1, R2, DESIGN, PLAN order. | Resolve the unique R3 tuple and each named owner from the captured `editBases`. Fill role, layer, path, base hash, edit ArtifactRef, content and captured superseded head including null. Reject duplicate, unavailable or ambiguous targets. |
| When required, `scopeEvidence.deviations` including explicit empty lists, and the existing question task reference only where allowed. | Bind the admitted Work request hash. Retain the current range, task and section checks. |
| Optional proposal-level `registrationRequest` entries selecting key and source path. | Bind each source digest from the captured selected P3 material, using the proposed R2 bytes when that source is replaced. Reuse the current declaration, eligibility and manifest checks. Never infer applicability from a missing binding. |
| Existing chat, evidence, observation and question fields under the admitted event grammar. | Preserve the complete batch. Never infer intent, a verdict, consent or a message from a body or an omitted field. |

Explanation and question turns carry no document bodies. CLEAR and registration-only FINDINGS each declare an empty edit list and carry the review alone. Missing edits never imply CLEAR. Chapter 5 determines whether the proposed changes suffice. Only Order derives dependent revalidations.

Align the R3 tag list, generated schema and decoder with the R3 prompt. Narrow the generic STAGE set to `AGENT_MESSAGE_FINAL`, `HUMAN_INPUT_REQUESTED`, `ARTIFACT_PROPOSAL_CREATED` and `OBSERVATION_RECORDED`. Exclude assistance completion and outcome tags from R3 provider output without changing human controls. Keep the stage batch rules for conversational anchors, questions and proposals. The correction projection admits only one FINDINGS proposal and one nonblank final message.

#### Integration, evidence and recovery

1. **Capture once.** In `stage.ts` share the same immutable selected P3 paths and digests with the existing prompt comparison and response projection. Preserve them, the source hash when applicable, offered bases, draft head and evidence through `operationFreeProjection` and correction narrowing. Preserve null as an explicit absent head or base. Fail a missing required capture before dispatch. Never fill an omitted identity from newly read project state.
2. **Render once per request.** Keep facts and review instructions in `stage-prompt.ts`. Remove R3 instructions to echo tuples, supersession, source hashes, embedded content and registration triples from the common stage prompt, decision text and correction prompt. Keep those facts available as context. In `opencode-turn.ts` render only the projected fields, allowed labels, ordering and exact markers for the actual prompt ID. Use the same renderer for productive work, format repair and material correction with their respective projections. No additional session or per-document calls.
3. **Decode and assemble.** In the shell separate the header and bodies before the generic JSON-array parser or closing-tag cleanup can run. Detect duplicate object keys at every depth by decoded name before lossy JSON object construction. Reject invalid Unicode before UTF-8 encoding. Supply the exact R2 body digest through the existing shell hashing boundary when R2 is replaced. Core resolves the declared sources against the capture, substitutes that digest only for the matching selected R2 path and assembles complete events. Reject missing, conflicting or unselected sources. Keep core free of file reads and shell imports. Preserve non-R3 decoding, including the existing OpenCode framing check.
4. **Admit once.** Apply canonical parsing and contextual checks to the whole result. Return it to the existing stage batch, freshness, registration and `validateReadinessEdits` checks. Compare current authority and draft identity against the captured values. Keep registration preparation and dependent revalidation at their existing owners. Persist only the fully admitted canonical batch. Consent hashes, document previews, publication, settlement and fresh reassessment consume those events unchanged. No browser, SQLite or historical event decoder sees wire data.
5. **Prove the request.** In `provider-invocation.ts` use the dispatch renderer in `readConfirmedProviderTurnEvidence` for the productive ID, repair ID with the operation-free projection, or correction ID with the narrowed projection and verified discrepancies. Re-derive each token and compare exact request bytes, capture links, ordering, hashes, session and model. A substituted request fails even if otherwise equivalent. Retain the existing feedback evidence sections. Historical inspection continues to pass a null prompt and verify original captures. No retained shape change, conversion or historical re-rendering follows from this encoding alone.

#### Failure selection

Use the failed validation step to select recovery. Split the current broad parse catch so an admission failure cannot be retried as formatting. Preserve safe diagnostics under §34.6 without rejected text or parser excerpts.

| First failure | Existing action |
|---|---|
| Malformed encoding, duplicate JSON keys, missing or broken framing, or a missing declared body | FORMAT_REPAIR may request a complete re-encoding under its own markers. Preserve content bytes. |
| Well-formed but forbidden field or event, identity override, duplicate or unoffered owner, extra or reordered body, invalid selection or contradictory batch | Reject the whole response without a follow-up. Distinguish an unknown label from a damaged delimiter. |
| Intact admitted batch with an eligible omission, including a required owner absent from both declaration and bodies | Use chapter 5 R3_CORRECTION. Compare the reconstructed registration triples, required owners and citations with the original obligations. If a revised R2 changes a previously requested registration digest, refuse that replacement under §11.2. Only a fresh review can change that obligation. |
| Changed inputs, cancellation, uncertain submission or interruption | Preserve the existing currentness and recovery disposition. Never reinterpret these as provider formatting errors. |

Retain the single follow-up limit across both kinds. Never combine replies or reuse a previous response token. A failed replacement leaves the prior revision in history and the WorkItem in R3.

## Decisions/rationale/rejected alternatives

Explicit binding additions distinguish public requirements from private rows in the same file. Automatic promotion of every LOCAL row would change project intent. A separate manifest edit between acceptance and reassessment would change the reviewed context. A second R3 registration path would allow ordinary publication and correction to diverge again.

## Compatibility/preservation

Existing bindings and current events need no rewrite. Use [external conversion](solution-design.md#external-conversion-of-existing-workitems) under GW-DOC-TECHNICAL-ARCHITECTURE §7 only for incompatible retained material. Preserve original bytes, digests, event IDs, source hashes, task bindings, answers and links. For a changed settled proposal verify the original consent and receipt against its original digest. Recompute the complete converted proposal digest and rebind both linked hashes together in the staged copy. Verify the chain before activation. Leave unaccepted drafts unaccepted. Refuse mismatches, ambiguous links or unproved consent. A second pass must change nothing. No bulk migration, archived WorkItem edits or runtime compatibility path.

## Failure behavior

For an unresolved decision or unavailable verification capability, show all findings and the exact missing prerequisite in chat. Withhold incomplete acceptance. After a separately authorized prerequisite changes, refresh the affected inputs in R3, invalidate stale consent and obtain a fresh assessment without replaying earlier stages. If the change alters source intent, stop and report the boundary.

Before publication reject stale or incomplete sets without writes. On interruption recognize only exact recorded bases and postimages, resume missing effects and refuse foreign bytes. Pending effects cannot authorize sign-off. If reassessment fails after settlement, retry the review alone.

## Validation obligations

### Implementation tasks

The [implementation plan](implementation-plan.md#readiness-refactoring) owns A1–A4 for chapter 5 and [A5](implementation-plan.md#a5--integrate-the-readiness-response) for chapter 6. A5 depends on the canonical amendments identified above.

### Behavioral checks

1. **Equivalence and scope.** Use unrelated identifiers and a different number of requirements. Omit one registered and one unregistered applicable key from R2. Include an unrelated row and a private LOCAL row. Compare ordinary publication and R3 correction by resulting manifest, document hashes, resolved dependencies, criterion bindings and currentness. Both omissions must be corrected. Only the missing binding is added.
2. **Recovery and refusal.** Exercise a changed manifest before consent and interruption between document and manifest publication. Verify refusal without writes in the first case and one complete settlement and review after retry in the second. Foreign bytes must survive untouched.
3. **Proof and reassessment.** Present a valid but ineffective gate and an unrelated change to the same document. The defect must remain visible. After a genuine correction verify the promised observation, keep later execution evidence due and retain the conversation at zero findings. A failed reassessment leaves publication intact. Retry the review alone.
4. **Same subject, different intent.** Review a records-retention procedure whose draft task deletes records. Correct the task and retain the documented steps without requesting deletion rights. With explicit delivery of an automated retention change, reject the same empty task block and demand an adequate proof plan. With both a procedure and a report generator requested, cover both but authorize only the generator. Verify a missing check is caught now and a future run result is never claimed. A taskless package must fail executable admission in every case.
5. **Response integrity.** Compare exact reconstructed events and document bytes for a four-owner revision with registration, a subset, registration alone, CLEAR, a question and an explanation. Include mixed line endings, a missing terminal newline, Unicode, nested fences and marker-like text. Reject a reserved-line collision, missing or reordered body, duplicate key or owner, foreign target, old envelope, trailing markup and stale head without publication. Verify both follow-ups separately, refusal of chaining and altered capture bytes, historical inspection across the upgrade and unchanged non-R3 requests.

### AWB acceptance example

For `work_f815f6b2-ae39-4e85-b5c8-3bf5c4545001`, use only Readiness. Compare the selected source `work_5c07f72f-bc1b-4ab2-8a50-9a571c8d5acc/requirements.md` against current mappings. At the observed baseline FR-01 through FR-13 were registered. Verify FR-01 through FR-20 individually, including the seven missing bindings, and their downstream coverage after settlement. Leave the source WorkItem untouched.

Keep this expected result outside the reviewer input. The request at line 18 asks for document review. R2 line 23 changes that outcome to modernization. Trace the effect through DESIGN to the executable `DEV-UPGRADE` objective at PLAN lines 147–149. Keep the procedure, recovery instructions, restored-state comparison and final disposition. Require no operational declarations, cluster access or execution results. Verify that one accepted revision corrects scope and registration together and reassessment stays in R3. These identifiers and counts belong only to this example.
