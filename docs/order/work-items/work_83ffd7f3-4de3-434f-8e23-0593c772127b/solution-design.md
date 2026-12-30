<!-- Order template: change-design-v2; authority: GW-DOC-LIFECYCLE-CONTEXT-V2, GW-DOC-TECHNICAL-ARCHITECTURE-V2, GW-P1-DOD, GW-P1-FCIS, GW-P1-SOC, GW-P1-CANONICAL-OWNERSHIP, GW-P1-DRY, GW-DOC-LIFECYCLE-CONTEXT, GW-DOC-TECHNICAL-ARCHITECTURE, GW-DOC-CANONICAL-CONTRACTS, GW-DOC-WORK-ITEM-DOCUMENT-SYSTEM, GW-FR-096-LIFECYCLE-AUTHORITY-DISPOSITION, GW-DOC-MARKDOWN-WORKBENCH, GW-DOC-WORK-LIFECYCLE, GW-DOC-SPECIFICATION-STANDARD, GW-DOC-WORKBENCH-UX, GW-DOC-OPENCODE-INTEGRATION-V1, GW-DOC-EXECUTION-CONTROL-PLANE, GW-DOC-VALIDATION-STANDARD, GW-DOC-INSTALLATION-READINESS -->

# From Work request to verified completion

**Proposed design for review · Order 0.6.0 · [Work request](work-request.md)**

The schema below is a candidate for the owners identified here. No current format, approved package or implementation authority changes with this document.

## Requirement-to-solution map

**One record per WorkItem, document role and revision.** Six portable roles describe the work. Approval binds the selected revisions. Execution and QA consume that binding and retain evidence in their existing event streams. A stage can have many attempts and competing proposals. A repository path holds one published revision at a time. A repair can publish several revisions together. The accepted revision comes from the human decision and its recorded dependencies.

Read the workflow forward to determine what may happen and backward to explain why it happened. Both directions follow the same identities.

```text
SOURCE → R1 ─┬─ terminal research or audit outcome
             └─ R2 → DESIGN → PLAN → R3 → Awaiting sign-off
                                             │ explicit sign-off
                                          Approval
                                             │ signed tasks
                                   execution and verification
                                             ├─ all no-op → already satisfied
                                             └─ candidate → QA → verified completion
```

The motivating [incident](../work_1a2720fa-709f-4a9b-8ed3-84e0b7007cdb/research.md) involved 20 valid project keys written as keys plus paths. The reader rejected prose before the table before reaching those values. In this design an author selects a key, explains its use in a separate field and sees the resolved path in the workbench. The same key feeds Design coverage and Plan validation.

| Existing obligation | What currently carries it | Proposed owner and consumer |
|---|---|---|
| Portable discovery and classification | JSON front matter, path, first H1 and ordered H2s | SOURCE identity and typed body feed discovery, intake and requested outcome selection. |
| Evidence, root cause and human judgment | R1 sections plus run outcome | R1 carries the explanation. The existing outcome and human decision select the next phase. |
| Applicability and requirement identity | First word, pipe positions, owner cell and selected P3 declarations | R2 entries identify requirements. Project resolution proves ownership. Registration remains a separate authorized effect. |
| Solution and preservation | DESIGN prose and authority comment | Review the solution against each selected R2 obligation. Declared refs identify governing inputs. |
| Delegated execution | PLAN prose, concurrency tables and a fenced object | The signed task block owns delegation. Each R2 obligation gets an explicit disposition against that block. |
| Review, deviations and returns | R3 headings, fixed CLEAR sentence, event edits, citations and return target | Findings identify issues. The proposal owns candidate effects. Human commands authorize Advance, repair or Return independently. |
| Sign-off and replay | Source hash, artifacts, dependencies, publication intents and Approval | Retain exact reviewed bytes. Approval identifies the execution baseline and closure. |
| Implementation and independent validation | Signed task, role-specific runs, gate and operation evidence | Bind each delegated criterion to the task's own acceptance reference. Reuse the signed proof targets and recorded results. |
| QA, completion and inspection | Task terminal events, candidate membership, review events and WorkItem transition | Derive the current candidate from exact successful members. A historical read cannot complete a task or publish a patch. |

## Canonical owner/affected boundaries

The replacement inventory uses the revision in the work request. Paths below are relative to the Order repository. Each row identifies a responsibility to retain when its input changes.

| Boundary | Current evidence | Design consequence |
|---|---|---|
| Intake and catalog | `src/core/contracts.ts:444–495`, `src/core/work-item-source.ts:142–383,396–402,526–732,737–902` | One role catalog owns versions, paths and body variants. Replace suffix assumptions, template recognition, title extraction and section parsing. Preserve outcomes and provenance. |
| Discovery and updates | `src/shell/work-item-source.ts:108–110`, `src/daemon/work-item-source.ts`, `src/daemon/source-observation.ts`, `src/daemon/artifact-commands.ts`, `src/daemon/server.ts:1084` | Use catalog paths and exact record reads and writes in place of Markdown-only body writes. Keep root confinement, duplicate detection, expected hashes and external conflict handling. |
| Documentation Git status | `src/daemon/work-item-documentation.ts:62` | Select lifecycle files by admitted role and root. Keep unrelated JSON outside documentation operations and preserve archive markers. |
| Applicability and registration | `src/core/governance.ts:371–541`, `src/daemon/registration.ts:54–81`, `src/daemon/stage-prompt.ts` | Replace filename, heading and table discovery with selected declarations. Reuse the same resulting-source and binding checks for comparison, proposal and publication. |
| Material selection | `src/core/authority-selection.ts:327–359`, `src/daemon/authority.ts:315–360` | Select versioned provisions and declared refs. Get task references from the same decoded Plan used in sign-off. Retain exact input bytes and ranges. |
| Prompt, response and replay | `src/core/provider-contract.ts`, `src/shell/opencode-turn.ts:621–659`, `src/daemon/stage-feedback.ts:154–210,320–335` | Preserve strict protocol decoding. Replace recovery by English labels with a verified selection of event identities. |
| Plan admission and execution | `src/core/execution.ts:627–695`, `src/daemon/stage.ts:282–287`, `src/daemon/stage-settlement.ts:765`, `src/shell/sqlite.ts:1219` | Delete productive fence extraction. A single Plan decoder supplies task IDs for questions, prospective coverage, signed reads and reconstruction from task rows. SQLite owns mutable progress only. |
| Conversion and installation | `scripts/convert-work-items.ts:290`, `src/installer/legacy-conversion.ts:485` | Keep old pins and old file discovery in the offline reader. Check compatibility before opening writable state. |
| Review and publication | `src/core/stage-admission.ts:1321–1332,1562–1629`, `src/daemon/stage.ts:239–291`, `src/daemon/proposal-publication.ts:215–289`, `src/daemon/stage-settlement.ts:166–275` | Bind judgments to exact records. Share material checks before recommendation and at command time. Keep effect selection separate. |
| Signing and execution | `src/daemon/approval-authority.ts:396–422,984–1017,1057–1217`, `src/core/execution.ts` | Resolve the reviewed closure from admitted artifacts. Materialize tasks from the signed Plan at the approved baseline. |
| Candidate proof and settlement | `src/core/candidate-verification.ts`, `src/daemon/candidate-proof.ts`, `src/daemon/qa-settlement.ts:264–482` | Pure checks consume verified evidence. The daemon obtains it and commits settlement after rechecking identity. |
| Progression and recovery | `src/core/lifecycle.ts`, `src/daemon/runtime.ts` | Use the existing transition owner on both first execution and recovery. No document-driven transition table. |
| Workbench | `ui/src/DocumentWorkspace.tsx:640`, `ui/src/ActivityWorkspace.tsx:253`, `ui/src/ReadinessWorkspace.tsx`, `ui/src/ProposalReview.tsx`, `ui/src/useWorkItemObservation.ts` | Inspect the decoded task block. Remove local Plan parsing from action admission. Render the daemon's action-specific evidence and preserve refusals through refresh. |

## Existing capability/reuse, behavior to replace, and necessary new concepts

Reuse the canonical identifiers, source classification, reference resolution, task grammar, run lineage and command semantics from `GW-DOC-CANONICAL-CONTRACTS`. Define the document variants once in the pure core. Derive static types, input schemas and allowed field choices from that owner. Renderers supply labels, order and localization. They may omit a label or change its wording without changing the value.

Keep a field when removing it would lose authored material or prevent a specific check. Discovery needs identity and version. Scope projection needs the requested outcome. Registration and coverage need obligation IDs and references. Review needs evidence of the subjects examined. Return and repair need finding IDs and exact locations. Explanations share one narrative surface per role. A new workflow engine, second task definition, per-screen DTO or document status would duplicate an existing owner.

## Technical requirements/architecture

Use one strict UTF-8 JSON file per published role under the existing WorkItem directory. The proposed basenames are `work-request.json`, `research.json`, `requirements.json`, `solution-design.json`, `implementation-plan.json` and `readiness-review.json`, in role order below. Markdown survives inside narrative strings. The normal editor exposes those strings directly with preview, alongside typed controls. Full source inspection, repository diffs and external edits remain possible. Exported Markdown has no discovery path.

| Layer | Responsibility |
|---|---|
| Functional core | Decode and validate closed variants, resolve references over supplied inputs, compare revisions, compute coverage and select permitted effects. Keep schema shape separate from checks requiring a whole package. |
| Shell | Read exact bytes, enforce path and encoding constraints, exchange provider payloads and perform guarded writes. Keep provider framing outside the document. |
| Daemon | Select the current inputs, freeze the reviewed bytes, coordinate checks, commands, transaction boundaries and recovery. Treat external changes as new observations. |
| Browser | Edit fields, preserve dirty work, render diffs and report validation locations. A successful local parse cannot grant consent. |

Dependency direction follows `GW-DOC-TECHNICAL-ARCHITECTURE` §§5–8. The core consumes canonical values, never the daemon, editor or filesystem. Keep schema decoding, semantic admission and publication orchestration at their respective existing boundaries.

## Contracts/state/data-flow changes

### Candidate schema and identity

This is design notation. Braces denote closed objects. Unmarked fields are required. A question mark permits omission. Null is forbidden unless an incorporated contract allows it. `T[]` permits zero entries, `T+` requires at least one. Unknown properties, duplicate JSON members, invalid Unicode and unsupported versions fail before use. No coercion, inferred variants or silent defaults.

- `Text` is nonblank lossless Markdown using the existing Markdown text constraints. Narrative may contain headings, tables, quoted prompts and code examples. None introduces a field.
- `Key` is a nonempty, case-sensitive string without whitespace or control characters. IDs are unique within each collection. Keys survive reordering. Never identify a row by its array position. A key rename requires updating all dependent references and fresh review. `TaskId` instead uses the exact ID from the existing signed task definition, including its validation rules.
- `Ref` is a nonempty canonical AuthorityRef. Resolve the whole key for its declared purpose under `GW-DOC-LIFECYCLE-CONTEXT`. R2 ownership uses selected project P3. Mandatory Order pins use the admitted distribution. Explicit stage and task refs use the project binding when declared, otherwise the applicable Order binding. Never strip a suffix, collapse origins or fall back from an invalid binding. `Refs` is an array of unique refs.
- A finding's `owner` identifies where resolution belongs. It grants no write permission. Only the existing edit and Return contracts select their respective targets.
- `narrative` holds human reasoning. The existing authoring questions remain prompts and review obligations under `GW-DOC-SPECIFICATION-STANDARD`. No heading, placeholder, number of paragraphs or phrase answers a machine check. Leave optional narrative absent when the structured content is sufficient.
- Names such as `WorkItemId`, `ProjectId`, `ConcernId` and `SignedTaskBlock` incorporate the corresponding existing canonical contracts. The notation introduces no aliases on the wire.

```text
Source = {
  formatVersion:2, role:"SOURCE", workItemId:WorkItemId,
  projectId:ProjectId, schemaId:WorkItemSchemaId, concernIds:ConcernId[],
  derivedFromWorkItemId?:WorkItemId, title:WorkItemTitle, body:Intake
}
Output = {
  formatVersion:2, role:"R1"|"R2"|"DESIGN"|"PLAN"|"R3",
  workItemId:WorkItemId, authorityRefs:Refs, body:OutputFor(role, source.schemaId)
}
```

Format 2 replaces the format 1 source envelope and its associated stage files. The decoder dispatches on the project format, role and SOURCE schema pin together. These pins preserve the kind and permitted outcomes. Format 2 replaces their legacy document grammar. SOURCE maps the old metadata `id` to `workItemId` and retains sorted unique concerns and immutable provenance. Reject orphaned outputs and mismatches with path, role, project or selected source. Bind its digest through the existing dependency proof. Never self-assert a revision, Git commit, attempt, time or phase in a body.

Order-generated bytes use the existing `canonicalUtf8` function in `src/core/canonical.ts`. External JSON can differ in whitespace or member order. Preserve the actual input bytes through review and publication. Never reserialize between consent and write. Record identity uses the digest of those bytes. The version selects the grammar, never the revision.

These shapes describe submitted material. Partial edits can remain in the editor. Missing required data fails validation. Semantic omissions such as an unsupported conclusion belong in review. Only the owner of a fact writes it. A downstream reference identifies the selected value without copying its definition.

### SOURCE and R1

| SOURCE schemaId | Intake body | R1 body | Subsequent roles |
|---|---|---|---|
| `change-v3`, `defect-v3` | `{outcome:Text, narrative?:Text}` | `{narrative:Text}` | R2, DESIGN, PLAN and R3 on the delivery path |
| `investigation-v2`, `audit-v2` | `{narrative:Text}` | `{narrative:Text}` | None |

The existing scope projection consumes the exact requested outcome or expected behavior from `outcome`. Give the reviewer the complete source, including constraints, exclusions and preservation evidence. R1 is a report. Diagnosis, contrary evidence, questions and conclusions need no separate identifiers. The typed outcome and human decision already select the next phase.

### R2

```text
Disposition = {kind:"LOCAL"}
            | {kind:"REFERENCE"|"DELTA", authorityRef:Ref}
Requirement = {id:Key, statement:Text, disposition:Disposition}
R2          = {requirements:Requirement+, narrative?:Text}
```

One entry represents one independently assessable obligation. Split obligations when their owner, expected result or delegation differs. Use separate rows for separate applicable owners. State the observable local consequence in the statement. For defects include reproduction and preservation obligations as applicable. R3 compares them to the original request and evidence. The parser cannot determine whether an obligation is missing or a compound statement should be split.

The ID links an R2 obligation to Plan coverage. Only the signed task's `acceptanceRefs` identify executable criteria under `GW-DOC-CANONICAL-CONTRACTS` §38.1. Apply `GW-FR-096-LIFECYCLE-AUTHORITY-DISPOSITION` and the existing adoption and registration paths in `GW-DOC-CANONICAL-CONTRACTS` §§11 and 37.2.

| Disposition | Consequence for this WorkItem |
|---|---|
| REFERENCE | Resolve the existing project P3 key and record the local consequence of the unchanged obligation. |
| DELTA | Identify the same existing owner and describe the proposed change. Where the permanent source needs amendment, use a separate GOVERNANCE proposal against the selected P3 path and exact base. Require explicit adoption and re-resolve the resulting authority before relying on the change. Accepting R2 or registering a key cannot amend that source. |
| LOCAL | Check that no selected owner already covers the obligation. Keep it private unless the human explicitly accepts registration for reuse. File selection alone has no effect. A subsequent consumer names the registered key. |

For a missing binding, reuse `registrationRequest` on the eligible R2 proposal or R3 repair set. Verify one declaration against the exact resulting selected source, including simultaneous R2 edits. Reject collisions, remapping and removal. Recheck the prospective manifest at acceptance and current ownership at Design entry. An unresolved amendment cannot be satisfied by adding a binding or relabelling the obligation LOCAL.

Example of one entry from the incident, with a local ID deliberately distinct from the selected project key:

```json
{
  "id": "RQ-01",
  "statement": "Limit execution to development. Exclude production.",
  "disposition": {"kind": "REFERENCE", "authorityRef": "FR-01"}
}
```

The binding is `FR-01`. The resolver supplies the selected source and digest. A duplicate declaration, unresolved key or unselected source fails even if the narrative names the correct file. A valid key alone cannot establish applicability.

### DESIGN

```text
Design = {narrative:Text}
```

Validate all external R2 owners against DESIGN authorityRefs. The selected Design revision supplies the reasoning for the whole package. R3 must assess how it handles each R2 entry, including LOCAL, and cite the relevant solution passage or report its absence. No machine action addresses an individual design decision, so the author need not assign decision IDs or maintain a second coverage table.

### PLAN

```text
Binding = {taskId:TaskId, acceptanceRef:Ref}
Coverage = {requirementId:Key, kind:"DELEGATED", bindings:Binding+}
         | {requirementId:Key, kind:"DOCUMENT_ONLY", reason:Text}
Plan = {taskBlock:SignedTaskBlock, coverage:Coverage+, narrative?:Text}
```

Use the existing task block unchanged. Render objectives, dependencies, boundaries and gates directly from it. Keep rationale, planning tradeoffs and verification instructions in narrative. Preserve the exact presence or absence of signed fields.

The pure coverage check has three independent obligations.

1. The set of coverage keys must equal the selected R2 IDs, each exactly once. Missing, extra or repeated rows fail. A document-only row cannot have bindings. A delegated row cannot have an empty list or repeated pair.
2. Form the set of all `(task.id, acceptanceRef)` pairs from the block. The union of delegated bindings must equal this set. Multiple obligations can legitimately share one pair. A pair on a different task gives no credit. Each external delegated obligation needs its owner in the union of authority and acceptance refs of its linked tasks. Independently retain §37.4 coverage of all external owners using PLAN authorityRefs for empty blocks and the task refs for nonempty blocks.
3. Resolve each acceptance reference and its proof through the existing task and material owners. At signing use the committed closure. At verification use the exact signed targets. Never manufacture a signed criterion from an R2 ID. If an intended delivery has no eligible binding, return it to its owner for resolution.

Document-only marks a proposed scope decision. R3 challenges it against SOURCE and checks each binding's meaning. An empty block cannot authorize delivery. For mixed plans a false document-only declaration or a real but unrelated binding is a substantive finding. Neither set equality nor a nonblank reason proves intent.

### R3

```text
Finding = {id:Key, owner:"SOURCE"|"R1"|"R2"|"DESIGN"|"PLAN"|
                         "EXTERNAL_AUTHORITY"|"HUMAN_DECISION", explanation:Text}
Subject = {kind:"AUTHORITY"|"SCOPE"|"PACKAGE"}
        | {kind:"REQUIREMENT", requirementId:Key}
        | {kind:"TASK", taskId:TaskId}
        | {kind:"EDGE", taskId:TaskId, prerequisiteId:TaskId}
        | {kind:"PAIR", left:TaskId, right:TaskId}
Check = {subjects:Subject+, evidence:Text, findingIds:Key[]}
Review = {checks:Check+, findings:Finding[], narrative?:Text}
```

The daemon selects the exact current review inputs before asking for an assessment. Use the existing run, authority, proposal base and artifact dependency evidence to bind the response. The reviewer cannot choose a smaller package. Compute the expected subjects once from those inputs in the core. Use that same set for the prompt, response validation and workbench display.

| Required subject | Question the evidence must answer |
|---|---|
| AUTHORITY | Are governing owners unique, selected and consistent across P1–P7? Which conflicts or missing decisions remain? |
| SCOPE | Compare SOURCE to the proposed effects in both directions. What is missing, unnecessary, incorrectly delegated or dependent on human judgment? |
| PACKAGE | Are R1 facts current, documents coherent and dependencies complete? Challenge minimum change, failure handling and preservation. |
| Each R2 ID | Identify the applicable solution passage and evaluate this obligation's exact Plan disposition, including LOCAL. Report missing design coverage, unjustified document-only claims or inadequate proof. |
| Each task ID | Check every signed binding against its claimed obligation, independent baseline, effect boundary and proof. Identify work requiring a cumulative task. |
| Each direct dependency | Identify the real prerequisite. Report any reliance on transferring another candidate's bytes. |
| Each potentially concurrent pair | Check mutation, contract, effect and verification isolation. Use every unordered pair with no dependency path in either direction, ordered by task ID in UTF-16 code units. This conservative review set grants no scheduling rights. |

Flatten the groups and require exact set equality with each subject occurring once. Group subjects only when the same evidence and findings apply. Require distinct finding references within each group. Every finding ID must be used and every reference must resolve. One finding may explain several failed checks. Its explanation covers the defect, consequence and remedy or required human decision. A missing passage, unsupported overlap or unresolved issue calls for a finding. No empty task graph can erase the three package checks or the R2 checks. If the selected inputs change, discard the obsolete observation and require a current assessment.

An interrupted response, absent subject, duplicate, unknown reference or unbound revision cannot yield CLEAR. Retain the attempt as evidence. Do not manufacture an assessment from a blank form. Only a complete, admitted response can project CLEAR with zero findings or FINDINGS with one or more. The existing proposal assessment is the sole runtime carrier of that projection. The validator establishes that the reviewer accounted for the selected inputs. It cannot establish that the reasoning is true. Independent judgment and human phase selection remain separate.

**Review completeness and repair eligibility are separate.** A finding can explain an unresolved source conflict, an external obligation or a missing human choice without supplying an edit. Identify the affected input or required decision in the existing explanation and check evidence. Cite the selected authority where available. Never invent a reference for a missing owner or parse the explanation to route a write.

| Finding owner | Resolution path |
|---|---|
| R1, R2, DESIGN or PLAN | Restrict document edits to admitted artifacts and exact bases in these four roles. A missing binding for a valid declaration may use the existing registration path. A proposed Return must independently match an eligible reached stage, finding and artifact. |
| SOURCE | Resolve through the originating request's guarded editing path. Re-evaluate downstream freshness against the changed source. |
| EXTERNAL_AUTHORITY | Resolve a defect in the governing source at its owner through the authorized amendment process. An R3 repair cannot rewrite that source. |
| HUMAN_DECISION | Present the choice to the authorized human. Only the existing explicit input or decision action can settle it. |

The last three categories supply neither a repair member nor a Return target. If any finding requires resolution outside the set, retain the full assessment and withhold Accept findings for the entire revision. Do not publish a subset or substitute a nearby stage. After resolution, reassess the current inputs. The human may independently choose revision, a permitted Return or Advance subject to each action's own checks.

### Citation identity

Keep the source hash and prerequisite question in the existing scope evidence. For a proposed deviation, replace the title-based comparison with the following location on the immutable proposal. The shell decodes the offered field and passage. The core resolves it uniquely against the daemon-selected base. Omission alone supplies no passage.

```text
Location = {owner:"R1"|"R2"|"DESIGN"|"PLAN", artifactRefId:ArtifactRefId,
            baseSha256:Sha256, path:Segment+, start:integer, end:integer}
Segment = fieldName | {id:Key} | {taskId:TaskId} | {requirementId:Key}
```

Walk from the record root through declared fields. Select R2 rows by ID, Plan coverage by requirement ID and tasks by signed task ID. For example, `["body","taskBlock","tasks",{"taskId":"T-01"},"objective"]` selects a single string. End at a narrative, statement, reason or task objective. Require a nonblank half-open range in the decoded string with zero-based UTF-16 offsets, no split surrogate pair and `0 <= start < end <= length`. Reject a missing, ambiguous or stale base location. An unchanged cited value cannot demonstrate repair. Deleting or renaming a cited member requires explicit review of the replacement before admission. Structured reference defects use field diagnostics rather than fabricated quotations.

### Authoring and Readiness

The core evaluates identical material for the same purpose consistently. Recommendation, observation and command use one rule with the appropriate selected inputs. A recommendation never authorizes publication. The daemon repeats the checks on fresh inputs before a write. No cached decision is a capability.

| Action | Inputs to the shared checks | Authorized consequence |
|---|---|---|
| Create or revise | Match the submitted variant to its admitted path, owner, base and selected upstream revisions. Validate references and scope, including R2 without registration. | Preserve evidence. Withhold an acceptance recommendation on failure. A draft alone cannot advance. |
| Advance R1 through PLAN | Check the exact proposal or eligible artifact, human-selected outcome, decision epoch and dependencies. Evaluate R2 additions against the prospective manifest. Validate Plan for review. | Publish the selected output and only explicitly authorized registration. Follow the existing kind-specific transition, including early terminal outcomes. |
| Review R3 | Evaluate the selected package using the subject check above. Check citations against their actual bases. A finding outside the edit roles needs no fabricated edit citation. | Admit a complete FINDINGS review even without a repair. Reject contradictory input and CLEAR with repairs. Retain proposed edits and registration requests only on the immutable proposal. |
| Advance R3 | Require the current settled assessment and current package under delivery checks. A proposed repair cannot fill a missing task. A superseded assessment or bare file cannot qualify. | Publish only the review and reach sign-off. A live conversation and writable repair targets are unnecessary. |
| Accept findings | Require the whole revision to be repairable, current OPEN interaction, no outstanding question and exact consent. Check the prospective set, including eligible registration, original citations, unchanged dependents and write guards. | Refuse before any write if one finding cannot be resolved. Otherwise apply the full consented set. Revalidation may update dependencies without rewriting a file. Retire the assessment and start one independent review. |
| Return or revise | Bind the human action to the current owner and sequence. Resolve affected dependencies with the existing lifecycle rules. | Preserve prior evidence. Recompute currency before using any downstream output. Never infer acceptance from a replacement. |

Keep `StageCompletion`, `StageDecision`, WorkItem decisions, revalidation receipts and repair consent in their existing streams. Replay proposal supersession, run lineage and human decisions there. A reviewer may challenge a requirement or task. Only its owning document can change it. Readiness evaluates the proposed package before execution. QA verifies evidence from actual execution.

### Sign-off, execution and terminal evidence

The following handoffs consume `GW-DOC-WORK-LIFECYCLE` §§2–6, `GW-DOC-EXECUTION-CONTROL-PLANE`, `GW-DOC-VALIDATION-STANDARD` and `GW-DOC-CANONICAL-CONTRACTS` §§6–10, 12–13, 17, 21, 23, 38 and 40. No additional execution, QA or completion file is introduced.

| Handoff | Existing owner and identity | Integration with the proposed records |
|---|---|---|
| Awaiting sign-off → Approval | Explicit human sign-off, exact SOURCE digest, committed PLAN and R3 roots, dependency closure, package hash and baseline | Verify the reviewed revisions against committed bytes. Resolve every Plan binding through the signed criterion resolver. Check the referenced gates, operations and material inputs. A matching local ID cannot establish proof adequacy. |
| Approval → execution | Signed Plan task ID under that Approval, materialized ExecutionTask ID and admitted Run | Read the verified Plan record from the approved closure. Reuse the same task block for scheduling, scope, exclusions, dependencies and permitted work. Keep mutable progress in execution state. Never read a newer draft as instructions for this run. |
| Builder → independent review | Exact candidate state, reviewer lineage, signed verification and operation bindings | Apply V0–V7 to the current candidate. For extended tasks resolve criterion targets from the signed task and verify the reviewer's exact proof event citations. A human-readable report or an operation exit code alone supplies no proof. |
| Defect → correction | Current finding, authorized task scope and remaining remediation entitlement | Preserve failed evidence, constrain the remediator to signed work and independently verify the replacement. A discovery beyond scope goes to the responsible upstream owner for a fresh decision. Never expand a task from reviewer prose. |
| Successful tasks → QA | Approval-scoped member selection and candidate hash under §38 | Prove one current terminal member per signed task. Retain no-op evidence alongside changed members. Keep independent patches separate. A partial set cannot settle. All-no-op work follows the existing V1 terminal path without opening QA. |
| QA → completion | Current round, candidate hash, verified proof, outstanding retained obligations and review sequence | Reuse successful proof. Targeted replay is limited to the authorized retained finding. Recheck membership under the transaction guard. Only coordinator VERIFIED settles the current changed candidate. No new human acceptance screen, automatic merge or deployment follows. |
| Completion → inspection | Retained Approval, terminal events, member identities, evidence digests and exact approved records | Follow those references back to the governing criterion. Label unavailable evidence explicitly. Reads never reconstruct authority from current files or mutate history. A later defect starts separate work. |

### Follow one obligation in both directions

For the R2 example, DESIGN explains how environment selection excludes production and declares `FR-01`. Suppose the selected authority supplies `DEV-BOUNDARY` as an executable acceptance reference. The task declares it in acceptanceRefs and covers `FR-01` in authorityRefs. PLAN links the obligation directly:

```json
{
  "requirementId": "RQ-01",
  "kind": "DELEGATED",
  "bindings": [{"taskId": "T-01", "acceptanceRef": "DEV-BOUNDARY"}]
}
```

R3 checks whether the signed proof for `DEV-BOUNDARY` actually exercises exclusion. If it only exercises a successful development request, raise a finding against PLAN. Accepting that finding may replace the Plan and trigger reassessment. Advancing the review cannot install the proposed proof.

After explicit sign-off, suppose the approved task binds that reference to a V3 gate. The independent reviewer cites the offered event for the current candidate. From VERIFIED, follow the round member to its terminal event, reviewer proof and exact gate evidence. Use the member's Approval to locate the signed task, then resolve `(T-01, DEV-BOUNDARY)` to the applicable coverage rows. Follow `RQ-01` to the approved R2, the R3 assessment of the selected Design and the signed source of `FR-01`. A different run passing a gate of the same name cannot complete this chain. No reverse index needs to be persisted.

## Decisions/rationale/rejected alternatives

### Storage after removing unused structure

SOURCE needs an addressable outcome, R2 needs owner bindings, PLAN needs tasks and R3 needs check membership. R1 and DESIGN need only narrative plus the common identities. JSON is a design choice. A single self-delimiting value lets the same decoder reject duplicate members and select the schema without scanning narrative. A JSON header followed by raw Markdown would improve direct text editing but would introduce a framing boundary and two editing modes for nested statements and long narrative. Choose one JSON value per role. Accept escaped strings and less readable raw diffs as costs. The workbench must show field changes and exact raw bytes before consent. If standalone raw Markdown editing remains mandatory, return this choice to product review before implementation.

A single file for all roles changes unrelated hashes. Editable sidecars need arbitration between copies. A database-only store loses repository portability. Adding a mandatory property for each authoring question would still force filler and would give no additional proof of reasoning.

### Boundaries outside the six documents

| Concern | Chosen integration | Failure rule |
|---|---|---|
| Selected project P3 | The project source owner supplies declarations with the selected edition. Read R2 row IDs directly. For permanent sources use explicit machine declarations in the selected source itself. The existing manifest resolver owns source selection and key-to-path bindings. | An unbound declaration may be considered for registration. It cannot resolve a consumer reference until bound. Reject a binding to a missing, ambiguous or foreign declaration. |
| Order provisions | The Order distribution producer carries the edition's selections in the existing `OrderAuthorityCatalog`. Apply its owner version, conditional defaults and exclusions through the existing selector. Retain the resulting `OrderAuthoritySource` on the selected ArtifactRef. | Reject mismatched editions, paths, digests and ranges. Never use a project alias to replace a mandatory Order pin. |
| Feedback custody | At request preparation store the ordered causal and durable RunEvent IDs with the exact captured request digest in invocation evidence. Render from the selected immutable events once. Recover by verifying the digest, membership, ordering and admitted lineage for each list. | Missing or inconsistent evidence blocks reuse. Old captures keep their original read-only attribution. Changing a translated label cannot select a different event. |
| Provider transport | Keep the explicit framing and complete-batch rejection in `src/shell/opencode-turn.ts`. For format 2, `src/core/provider-contract.ts:261–320` drops authored result from the header and adds the selected field path to a passage. Supply only roles and field choices from admitted bases. Decode exact bodies, validate the review and project the result before constructing the existing event. | Refuse duplicate owners, ambiguous framing, partial bodies and contradictory control events. A correction turn still requires FINDINGS. |
| Eligibility and polling | In the proposed §18 contract add a required action to the exact proposal observation in `src/daemon/server.ts:584–608`. Use REVIEW for ordinary publication and REPAIR only for R3 findings. Include action in the query key. Keep the existing exact proposal response and typed errors. | Refuse an unsupported action. A repair refusal cannot veto Advance. An observation for an earlier sequence cannot grant permission. |

### Edition selection and freshness

The edition index is a transient lookup owned by the existing core authority resolver under `GW-DOC-LIFECYCLE-CONTEXT` and `GW-DOC-CANONICAL-CONTRACTS` §§5, 14, 37.1–37.2 and 39. It has no independent file, registry, identifier or mutation path. The project and Order carriers above remain separate. Only their validation of exact bytes and ranges is shared.

Resolve the purpose and origin first. Derive the lookup from the selected artifact bytes and their verified digest. For a project declaration, use the explicit key and declaration location in those bytes. For Order, match the admitted catalog entry by exact ref, owner version, repository path, layer and source digest. Validate nonempty half-open UTF-8 byte spans at scalar boundaries within that edition. Preserve sorted, coalesced Order ranges. No search by heading, label or remembered path can repair a mismatch.

Re-resolve at observation, adoption and sign-off against the applicable inputs. A changed binding, selected source, digest, applicable range or default selection invalidates dependent projections even when the key is unchanged. Use the existing dependency and approval freshness checks before further effects. Never allow a cached lookup to supply missing evidence.

## Compatibility/preservation

### Version selection

Propose `workItems.documentFormat = 2` in the project manifest. Absent means the existing Markdown family. The format 2 runtime requires the explicit value, matching envelope version and supported role/schema combination. Reject unknown future versions, mixed directories, duplicate role files and unrecognized schema pins before writes. Keep the existing embedded task-block version independent. A client, daemon, provider contract or installer without the selected capabilities cannot operate the converted project. Check the stopped installation and every configured project before activation. Never probe a second parser after failure.

### Offline transition and evidence

| State at the stopped snapshot | Disposition |
|---|---|
| Drafts, archived sources and ordinary documents | Inventory every ID, path, mode, digest, reference, archive marker and dependency. Preserve narrative and exact originals. Convert only unambiguous fields. Never infer delegation, corrections or a completed review. Missing coverage or judgments require explicit author resolution before activation. |
| Open interaction or pending proposal | Preserve attempts, questions, order, messages, actor, selection and target identities. Carry compatible history as evidence. If a live proposal, request or obligation cannot continue with identical meaning, block conversion until resolved under the old installation. |
| Interrupted write or repair | Reconcile the existing intent against original targets before conversion. Stop on unknown custody or foreign bytes. Never replay an old intent against renamed paths. |
| Current signed execution or QA, including holds | Finish under the pinned installation or obtain the governed human handback first. Do not rebind an Approval, resume a signed task from converted bytes or discard a retained obligation. |
| Historical signed material and terminal results | Preserve exact original files, approval, order, events, hashes and actor attribution. Resolve from the signed baseline manifest and retained closure, including the exact Order source version and ranges. Missing or inconsistent proof is unavailable. Never substitute today's catalog or working tree. Use the pinned offline reader only for read-only inspection. |
| Converted authority inputs | Rebuild the transient lookup from the staged manifest, resulting project declarations and admitted target distribution. Verify each binding and selected range before switching. Block activation on ambiguous or unrepresentable inputs. Keep the old signed selection untouched. |

Bind a restart journal outside discovery to the stopped database and project snapshots, intended paths, modes and hashes. Stage the complete replacement, including manifest selectors, reference paths and stored links. Verify identity counts, complete closure and discovery before switching. Recheck inputs under exclusive custody. On interruption resume only from exact preimages or verified postimages. On failed activation restore the matched repository and database snapshots together before reopening. Stop for reconciliation if any third state appears. No mixed productive readers or dependency on the conversion journal after activation.

Changed documents require fresh review. A display preference changes no input. A file whitespace change alters its digest. Rollback after new productive events requires separate recovery preserving those events.

### Decisions required before implementation

The following owners must adopt the changes together. This design does not override their current requirements.

- `GW-DOC-WORK-ITEM-DOCUMENT-SYSTEM`, `GW-DOC-MARKDOWN-WORKBENCH` and `GW-DOC-WORKBENCH-UX` own portability, external editing, source inspection, diffs and status presentation.
- `GW-DOC-SPECIFICATION-STANDARD`, `GW-DOC-LIFECYCLE-CONTEXT` and `GW-DOC-WORK-LIFECYCLE` own authoring obligations, review evidence and human decisions. Replace the prescribed ledger and verdict layout only through those owners.
- `GW-DOC-TECHNICAL-ARCHITECTURE` §§11, 30, `GW-DOC-CANONICAL-CONTRACTS` §§6–14, 16–19, 25, 31–32, 35, 37–40 and `GW-DOC-OPENCODE-INTEGRATION-V1` own the selected representation, resolution, transport and proof. Coordinate stopped conversion with `GW-DOC-INSTALLATION-READINESS` §6.

## Failure behavior

Before sign-off, a changed input reopens only the dependent decisions selected by the currentness owner. After sign-off, recheck the signed material set before effects. Material drift pauses work for governed handback and fresh approval. An unrelated commit alone does not move the baseline. Preserve cancellation, exhausted remediation and explicit blocks across restart.

On involuntary interruption, recover the existing intent, run or QA round from durable identities. Reconcile pending shared effects through their signed observer before any repeat. If the outcome is unknown, withhold the mutation. Continue eligible work automatically when transient prerequisites recover. A durable QA hold preserves successful members. Resume requires proof that the exact held prerequisite recovered and that the round, Approval and sequences still match.

Report the role, revision, field location, expected constraint and offending reference. A refusal at `R2 / requirements / RQ-01 / disposition / authorityRef` can explain that the selected key is unknown without guessing the intended replacement. Keep the draft accessible. Withhold advancement, writes and registration. A retry follows the stage's existing authorization.

Keep the last settled refusal for each action visible during refresh, including a failed first poll with no prior success. Track connectivity separately. Only a settled replacement or changed proposal, decision owner or material revision clears it. A superseded request cannot replace a newer observation. Pending or retained evidence never enables submission. Require current sequence and identity at dispatch and recheck under daemon custody. On external edits preserve the local draft and require explicit reconciliation. After an interrupted write, compare recorded intent and target bytes before continuing. Stop on foreign content.

## Validation obligations

These are proposed acceptance observations. They have not been executed.

| Case | Observable result |
|---|---|
| Import all four kinds, including terminal Research | Selected fields survive round trip. Invalid downstream roles are refused. No fabricated completion. |
| Repeat the 20-owner incident with explanation, paths, pipes and example fences inside narrative | Exactly 20 intended keys resolve. A path appended to a key is refused at that field before recommendation, with and without registration. |
| Reorder entries, rename labels or translate the CLEAR message | Links resolve by ID. Rendering cannot alter approval inputs. A rewritten source file still triggers freshness checks. |
| Link only RQ-01 while the design discusses RQ-01 and RQ-02 and the task mentions RQ-01 and RQ-03 | Both omitted coverage rows fail independently. Shared wording grants no credit. |
| Supply a duplicate obligation, an empty delegated set, an unknown authority or a binding on the wrong task | Reject at the exact field. No prose explanation substitutes for a missing key. |
| Substitute a real but irrelevant proof or mark requested delivery document-only | Mechanical resolution alone makes no claim of adequacy. Independent review must challenge the mismatch. |
| Submit no checks, omit one independent pair, duplicate a check, or change the selected base after review | No CLEAR result. A complete check set with zero findings may report CLEAR. Neither case implies human consent. |
| Propose a DELTA on a stale P3 base and offer registration instead of an adopted amendment | Refuse the amendment and any reliance on the proposed bytes. Preserve the original authority and manifest. A LOCAL declaration stays private without explicit registration consent. |
| Combine a valid PLAN edit with an external-authority finding. Repeat with SOURCE and a human choice. | Retain complete FINDINGS. Refuse whole-set repair without any file or manifest write. No invented Return target. Evaluate Advance independently. |
| Review empty and mixed Plans | Empty review succeeds when otherwise valid. Delivery fails for zero tasks. Only signed tasks can execute. |
| Give one task two acceptance references and supply evidence for the other one | The missing binding remains unproved. Shared legitimate targets reuse the same verified event. |
| Sign, then change a material authority or only an unrelated file | Material drift prevents new effects. The unrelated edit leaves the approved baseline intact. |
| Replace a failed candidate and present its predecessor's proof | Reject the old evidence. Verify the corrected member independently within signed scope. |
| Settle all-no-op, mixed and incomplete member sets | Only all-no-op terminates at V1. Mixed work retains no-op evidence in QA. An incomplete set cannot verify. |
| Lose a shared operation result or restart during a held QA round | Observe before repeating a mutation. Resume only the exact restored hold. Repeated recovery cannot duplicate settlement. |
| Inspect a completed criterion after later edits | Resolve the approved revisions and exact evidence. No inspection write, implicit patch merge or delivery. |
| Retry after provider loss, return upstream, interrupt repair, then recover twice | No stale approval, inferred consent, duplicate writes or duplicate reassessment. The explicit decision and exact revision determine recovery. |
| Poll through refusal, pending refresh, connectivity loss and replacement | Stable relevant feedback and no stale enablement. |
| Keep the same key but change its selected source, supply an inconsistent catalog digest or point outside the edition | Reject the inconsistent selection before projection or cutover. Historical reads still use their own signed inputs. An absent retained source yields unavailable evidence. |
| Translate a feedback header or truncate a framed response | Recover the same verified event selection despite wording changes. Refuse the partial response. |
| Open a future version, both paths for one role or a live old-format obligation | Fail before mutation. Never retry with a different decoder or invent consent. |
| Convert a clone containing signed evidence, interrupt and restore | Original approval remains bound to original bytes. Verify discovery, Git status, signed inspection and task reconstruction against the matching snapshot. |
