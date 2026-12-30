<!-- Order template: change-design-v2; authority: GW-DOC-LIFECYCLE-CONTEXT-V2, GW-DOC-TECHNICAL-ARCHITECTURE-V2, GW-P1-DOD, GW-P1-FCIS, GW-P1-SOC, GW-P1-CANONICAL-OWNERSHIP, GW-P1-DRY, GW-DOC-TECHNICAL-ARCHITECTURE, GW-DOC-CANONICAL-CONTRACTS, GW-DOC-WORK-ITEM-DOCUMENT-SYSTEM, GW-DOC-MARKDOWN-WORKBENCH, GW-DOC-WORK-LIFECYCLE, GW-DOC-SPECIFICATION-STANDARD, GW-DOC-WORKBENCH-UX, GW-DOC-OPENCODE-INTEGRATION-V1, GW-DOC-EXECUTION-CONTROL-PLANE, GW-DOC-VALIDATION-STANDARD -->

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
| Solution and preservation | DESIGN prose and authority comment | Explicit requirement links identify what each design decision covers. Declared refs still prove governing inputs. |
| Delegated execution | PLAN prose, concurrency tables and a fenced object | The existing signed task block owns delegation. Explanations reference task IDs and never define extra tasks. |
| Review, deviations and returns | R3 headings, fixed CLEAR sentence, event edits, citations and return target | Findings identify issues. The proposal owns candidate effects. Human commands authorize Advance, repair or Return independently. |
| Sign-off and replay | Source hash, artifacts, dependencies, publication intents and Approval | Retain exact reviewed bytes. Approval identifies the execution baseline and closure. |
| Implementation and independent validation | Signed task, role-specific runs, gate and operation evidence | Bind each delegated criterion to the task's own acceptance reference. Reuse the signed proof targets and recorded results. |
| QA, completion and inspection | Task terminal events, candidate membership, review events and WorkItem transition | Derive the current candidate from exact successful members. A historical read cannot complete a task or publish a patch. |

## Canonical owner/affected boundaries

The replacement inventory uses the revision in the work request. Paths below are relative to the Order repository. Each row identifies a responsibility to retain when its input changes.

| Boundary | Current evidence | Design consequence |
|---|---|---|
| Intake and document catalog | `src/core/work-item-source.ts:142–383,396–402,526–732,737–902` | Replace template recognition, title extraction and section parsing with typed selection by role and kind. Keep path, identity, discovery and conflict checks. |
| Applicability and coverage | `src/core/governance.ts:371–541`, `src/core/execution.ts:627–695` | Supply explicit declarations and references to the same pure checks. Preserve independent project selection and task validation. |
| Authority and evidence | `src/core/authority-selection.ts:327–359`, `src/daemon/stage-feedback.ts:154–210,320–335` | Provision selection and captured feedback require separate owner changes. No document can certify which inputs a run consumed. |
| Review and publication | `src/core/stage-admission.ts:1321–1332,1562–1629`, `src/daemon/stage.ts:239–291`, `src/daemon/proposal-publication.ts:215–289`, `src/daemon/stage-settlement.ts:166–275` | Bind judgments to exact records. Share material checks before recommendation and at command time. Keep effect selection separate. |
| Signing and execution | `src/daemon/approval-authority.ts:396–422,984–1017,1057–1217`, `src/core/execution.ts` | Resolve the reviewed closure from admitted artifacts. Materialize tasks from the signed Plan at the approved baseline. |
| Candidate proof and settlement | `src/core/candidate-verification.ts`, `src/daemon/candidate-proof.ts`, `src/daemon/qa-settlement.ts:264–482` | Pure checks consume verified evidence. The daemon obtains it and commits settlement after rechecking identity. |
| Progression and recovery | `src/core/lifecycle.ts`, `src/daemon/runtime.ts` | Use the existing transition owner on both first execution and recovery. No document-driven transition table. |
| Workbench | `ui/src/DocumentWorkspace.tsx`, `ui/src/ActivityWorkspace.tsx`, `ui/src/ReadinessWorkspace.tsx`, `ui/src/useWorkItemObservation.ts` | Edit typed values and narrative, display exact evidence and keep a refusal visible during refresh. Consume daemon eligibility. |

## Existing capability/reuse, behavior to replace, and necessary new concepts

Reuse the canonical identifiers, source classification, reference resolution, task grammar, run lineage and command semantics from `GW-DOC-CANONICAL-CONTRACTS`. Define the document variants once in the pure core. Derive static types, input schemas and allowed field choices from that owner. Renderers supply labels, order and localization. They may omit a label or change its wording without changing the value.

The new concepts are a versioned document envelope, stable identities for entries that other entries reference, and a typed location within a pinned revision. Do not introduce a generic workflow engine, a second task definition, a per-screen DTO or a document status that competes with the daemon.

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
- `Ref` is a nonempty canonical AuthorityRef. A reference resolves as a whole against the selected authority. An embedded path or descriptive suffix is never stripped. `Refs` is an array of unique refs. Required defaults come from the applicable authority catalog.
- `Issue` is `{id:Key, question:Text}`. A resolved issue leaves the open list and its resolution belongs in the affected content and decision history. An empty list means none recorded. It cannot prove sufficiency.
- Names such as `WorkItemId`, `ProjectId`, `ConcernId` and `SignedTaskBlock` incorporate the corresponding existing canonical contracts. The notation introduces no aliases on the wire.

```text
Source = {
  formatVersion:1, role:"SOURCE", workItemId:WorkItemId,
  projectId:ProjectId, schemaId:WorkItemSchemaId, concernIds:ConcernId[],
  derivedFromWorkItemId?:WorkItemId, title:WorkItemTitle, body:Intake
}
Output = {
  formatVersion:1, role:"R1"|"R2"|"DESIGN"|"PLAN"|"R3",
  workItemId:WorkItemId, authorityRefs:Refs, body:OutputFor(role, source.schemaId)
}
```

The version belongs to this JSON family. Discovery chooses a declared format before decoding. SOURCE maps the old metadata `id` to `workItemId` and retains sorted unique concerns and immutable provenance. Its schema ID selects the kind. Each output must match the directory, expected role and selected SOURCE. The source digest in the existing dependency proof binds that selection. Reject orphaned or mismatched outputs. The path, Git commit, digest, attempt, time and current phase are never self-asserted by the document.

Order-generated bytes use the existing `canonicalUtf8` function in `src/core/canonical.ts`. External JSON can differ in whitespace or member order. Preserve the actual input bytes through review and publication. Never reserialize between consent and write. Record identity uses the digest of those bytes. The version selects the grammar, never the revision.

All records below describe complete submitted material. Incomplete edits may remain in the editor. Required arrays with no entries use `[]`. Where a narrative obligation is inapplicable, explain why. A syntactically complete record is still subject to semantic review. The proposed criterion coverage, decision links and concurrency checks strengthen current admission and need acceptance by the functional and contract owners.

### SOURCE and R1

The four catalog pins select the following bodies. A cell lists required `Text` fields unless a type is shown. Each name corresponds to the current intake or Research prompt in catalog order. R1 verdict fields carry rationale only. The proposed outcome comes from the existing typed run event.

| SOURCE schemaId | Intake | R1 |
|---|---|---|
| `change-v3` | requestedOutcome, currentContext, constraints, evidence | currentState, evidence, governingBasis, producerConsumerPath, downstreamInvariants, unresolved:Issue[], verdictRationale |
| `defect-v3` | observedBehavior, expectedBehavior, reproduction, preservation, impact | reproduction, rootCause, producerCarrierConsumerPath, downstreamEffects, governingBasis, unresolved:Issue[], verdictRationale |
| `investigation-v2` | question, significance, knownEvidence, boundary | questionExamined, evidenceForAndAgainst, findings, unresolved:Issue[], conclusion |
| `audit-v2` | target, governingCriteria, exclusions, requestedEvidence | targetAndCriteria, evidenceByCriterion, findings, verdictRationale |

Use `requestedOutcome` or `expectedBehavior` for the delivery scope input. Investigation and Audit allow SOURCE and R1 only. No empty downstream records are manufactured. For a negative Research outcome, record the evidence explaining why the alleged cause or effect was absent. The existing kind-specific outcome rules still apply.

### R2

```text
Disposition = {kind:"LOCAL"}
            | {kind:"REFERENCE"|"DELTA", authorityRef:Ref}
Requirement = {id:Key, statement:Text, disposition:Disposition}
Criterion   = {id:Key, requirementIds:Key+, expectation:Text,
               purpose:"OUTCOME"|"REPRODUCTION"|"PRESERVATION"}
CommonR2    = {basis:Text, requirements:Requirement+, outcome:Text,
               criteria:Criterion+, exclusions:Text, open:Issue[]}
ChangeR2    = CommonR2 plus {negativeBehavior:Text, constraints:Text}
DefectR2    = CommonR2 plus {preservation:Text}
```

For Change, basis binds intent to R1 and criteria describe observable outcomes. For Defect, basis explains the proven cause and criteria must include reproduction and preservation. Each criterion names distinct existing requirements. Every requirement has at least one criterion. Each applicable external owner gets a separate entry. A LOCAL entry has no external owner. Preserve its private scope. Use its explicit ID when that document is independently selected as a declaration source. Registration requires its own authorization.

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
Decision = {id:Key, requirementIds:Key+, solution:Text, rationale:Text, rejected:Text}
CommonDesign = {decisions:Decision+, ownership:Text, reuse:Text,
                replace:Text, additions:Text, preservation:Text,
                failureBehavior:Text, validation:Text}
ChangeDesign = CommonDesign plus {architecture:Text, contractsAndFlow:Text}
DefectDesign = CommonDesign plus {producerCause:Text, minimumCorrection:Text}
```

Resolve requirement IDs against the selected R2. Cover every requirement, including LOCAL. Separately verify that all external R2 owners occur in DESIGN authorityRefs. This retains the current authority check while making local traceability explicit. The map is rendered from decisions. Defect ownership names the correction boundary and preservation includes downstream consumers.

### PLAN

```text
Binding = {taskId:TaskId, acceptanceRef:Ref}
Trace = {id:Key, decisionId:Key, criterionId:Key, bindings:Binding[], explanation:Text}
TaskAnalysis = {taskId:TaskId, baselineIndependence:Text, orderingRationale:Text,
                effectBoundary:Text, independentValidation:Text, safeOverlap:Text}
Plan = {taskBlock:SignedTaskBlock, trace:Trace+, analysis:TaskAnalysis[],
        ownershipAndCheckpoints:Text, productionAndValidationSurface:Text,
        replacements:Text, completionEvidence:Text, minimumChange:Text,
        verification:Text}
```

The same body covers both kinds. Defect verification addresses reproduction, regression and preservation. The task block remains the sole source of objectives, dependencies, scope, exclusions, change surfaces, authority, acceptance, operations, criterion proofs, concerns and gates. Preserve absence of optional signed fields. Render the concurrency table by joining analysis to that block. Require one analysis per task and none for absent tasks.

One trace row per distinct decision and criterion pair. They must share a requirement. Each binding references an existing task and one exact member of its acceptanceRefs. The pair is a foreign key. Never copy proof targets, gate definitions or execution results into trace rows. Reject duplicate bindings within a row. Cover every decision, criterion and delegated task acceptance reference. Multiple rows may use the same binding. Resolve the signed proof once per applicable task and target.

Empty bindings require an explanation of the document-only consequence for that row. An empty block remains reviewable with no analysis and cannot pass delivery. A mixed package delegates only the tasks in the block. A local criterion ID does not create a project authority, an acceptance reference or permission to run an operation.

### R3

```text
Finding = {id:Key, owner:"R1"|"R2"|"DESIGN"|"PLAN", problem:Text,
           consequence:Text, correction:Text, question?:Text}
Pair = {left:TaskId, right:TaskId, coupling:Text, overlapEvidence:Text}
Dependency = {taskId:TaskId, prerequisiteId:TaskId, rationale:Text,
              candidateTransferRequired:boolean}
Review = {verdictRationale:Text, findings:Finding[], topology:Text,
          traceability:Text, completeness:Text, evidence:Text,
          adversarialReview:Text, pairs:Pair[], dependencies:Dependency[]}
```

Derive the advisory assessment result from findings membership. Zero renders CLEAR, otherwise FINDINGS. An unresolved material conflict requires a finding. Render the open decision ledger from findings with a question. Only a run input request can open an interaction. The proposed return target resolves to a finding and selected artifact. The human command still selects the destination. The review's traceability field explains the reviewer's assessment of coverage. Display the underlying links directly from R2, DESIGN and PLAN.

Pair entries reference two distinct proposed Plan task IDs in ascending UTF-16 code unit order with no duplicate pairs. Include a row for each pair assessed for overlap. Missing evidence cannot establish safety. Dependency entries correspond one-to-one to declared ordering edges. A required candidate transfer exposes a planning defect and requires a finding. No rows exist for nonexistent tasks. Neither review table modifies dependencies.

### Citation identity

Keep the source hash and prerequisite question in the existing scope evidence. For a proposed deviation, replace the title-based comparison with the following location on the immutable proposal. The shell binds the provider's unique passage to the daemon-selected base. Omission alone supplies no passage.

```text
Location = {owner:"R1"|"R2"|"DESIGN"|"PLAN", artifactRefId:ArtifactRefId,
            baseSha256:Sha256, path:Segment+, start:integer, end:integer}
Segment = fieldName | {id:Key} | {taskId:TaskId}
```

Walk from the record root through declared object fields by name. Select collection members by `id`, or by `taskId` for Plan analysis and the corresponding signed task's `id` for tasks. For example, `["body","taskBlock","tasks",{"taskId":"T-01"},"objective"]` selects a single string. End at a narrative string or task objective. Require a nonblank half-open range in the decoded string with zero-based UTF-16 offsets, no split surrogate pair and `0 <= start < end <= length`. Reject a missing, ambiguous or stale base location. An unchanged cited value cannot demonstrate repair. Deleting or renaming a cited member requires explicit review of the replacement before admission. Structured reference defects use field diagnostics rather than fabricated quotations.

### Authoring and Readiness

The core evaluates the same material rule wherever it is needed. A provider recommendation, background observation and submitted command differ in which inputs are current and which effects are authorized. They cannot disagree about the validity of identical material for the same purpose. The daemon repeats the check against fresh inputs before a write. No cached decision is a capability.

| Action | Inputs to the shared checks | Authorized consequence |
|---|---|---|
| Create or revise | Match the submitted variant to its admitted path, owner, base and selected upstream revisions. Validate references and scope, including R2 without registration. | Preserve evidence. Withhold an acceptance recommendation on failure. A draft alone cannot advance. |
| Advance R1 through PLAN | Check exact proposal or eligible artifact, current outcome, decision epoch and dependencies. Evaluate R2 additions against the prospective manifest. Validate Plan for review. | Publish the selected output and only explicitly authorized registration. Follow the existing kind-specific transition, including early terminal outcomes. |
| Review R3 | Evaluate the selected upstream package, all trace bindings and the original bases for citations. The reviewer assesses applicability, missing obligations, proof adequacy, authority conflicts and unsafe overlap. | Bind the derived result to the proposal at the provider boundary. Reject contradictory input and any CLEAR correction. Retain edits and registration requests only on the immutable proposal. |
| Advance R3 | Require the current settled assessment and current package under delivery checks. A proposed repair cannot fill a missing task. A superseded assessment or bare file cannot qualify. | Publish only the review and reach sign-off. A live conversation and writable repair targets are unnecessary. |
| Accept findings | Require the exact open interaction and consent. Check the prospective repaired set for review, including registration, original citations, unchanged dependents and write guards. | Apply only the consented set. Revalidation may update dependencies without rewriting a file. Retire the assessment and start one independent review. |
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

### Follow one criterion in both directions

Suppose the R2 example's `AC-01` requires production exclusion for `RQ-01`. DESIGN decision `D-01` explains the boundary and names `RQ-01`. DESIGN also declares external owner `FR-01`. PLAN joins that decision and criterion to an illustrative, separately resolved signed reference:

```json
{
  "id": "TR-01",
  "decisionId": "D-01",
  "criterionId": "AC-01",
  "bindings": [{"taskId": "T-01", "acceptanceRef": "DEV-BOUNDARY"}],
  "explanation": "Verify the selected environment before any mutation."
}
```

R3 checks whether the signed proof for `DEV-BOUNDARY` actually exercises exclusion. If it only exercises a successful development request, raise a finding against PLAN. Accepting that finding may replace the Plan and trigger reassessment. Advancing the review cannot install the proposed proof.

After explicit sign-off, suppose the approved task binds that reference to a V3 gate. The independent reviewer cites the offered event for the current candidate. From VERIFIED, follow the round member to its terminal event, reviewer proof and exact gate evidence. Use the member's Approval to locate the signed task, then resolve `(T-01, DEV-BOUNDARY)` to every applicable trace row. Follow `AC-01` and `D-01` to the original requirement and selected authority. A different run passing a gate of the same name cannot complete this chain. No reverse index needs to be persisted.

## Decisions/rationale/rejected alternatives

Choose separate role-specific records over one mutable WorkItem file. A single file would change unrelated hashes and blur multi-member consent. Choose explicit fields over a more permissive Markdown parser. No parser can decide whether an example task is intended execution. Avoid editable sidecars and generated Markdown copies in discovery because conflicting revisions would need another arbitration policy. A database-only model loses repository portability.

Do not copy the governance catalog or conversation into the document. Permanent P3 declarations outside WorkItems need an explicit source-owned key index bound to the exact edition before heading discovery can retire. Order provision selection needs equivalent stable identifiers. Captured feedback needs ordered event identities bound to the exact request digest. Those are separate contracts. The proposed records cannot replace them or the provider transport.

## Compatibility/preservation

The current owner set still requires Markdown paths, exact source editing, stage templates and fenced tasks. Adoption requires coordinated decisions in `GW-DOC-WORK-ITEM-DOCUMENT-SYSTEM`, `GW-DOC-MARKDOWN-WORKBENCH`, `GW-DOC-WORKBENCH-UX`, `GW-DOC-TECHNICAL-ARCHITECTURE` §§11, 30, `GW-DOC-CANONICAL-CONTRACTS` §§7, 11, 31–32, 35, 37–40 and `GW-DOC-OPENCODE-INTEGRATION-V1`. This proposal trades raw standalone Markdown editing for exact editable narrative fields and full JSON inspection. That trade requires product acceptance before cutover.

Use the existing offline conversion boundary. Inventory source pins, paths, hashes, manifest bindings, active proposals and signed history. Resolve ambiguous ledger rows, missing links, mixed formats and contradictory assessments explicitly. Do not synthesize missing judgments. Stage a complete project conversion including affected refs and discovery metadata. Verify the resulting closure against the stopped snapshot. Resume or restore from the conversion journal. Never discover both formats for one role.

Preserve original bytes and chronology for signed and historical material. A converted revision requires fresh review. A presentation preference changes no input. Even whitespace changes to a reviewed file change its exact digest. Never normalize an external edit into an existing approval.

## Failure behavior

Before sign-off, a changed input reopens only the dependent decisions selected by the currentness owner. After sign-off, recheck the signed material set before effects. Material drift pauses work for governed handback and fresh approval. An unrelated commit alone does not move the baseline. Preserve cancellation, exhausted remediation and explicit blocks across restart.

On involuntary interruption, recover the existing intent, run or QA round from durable identities. Reconcile pending shared effects through their signed observer before any repeat. If the outcome is unknown, withhold the mutation. Continue eligible work automatically when transient prerequisites recover. A durable QA hold preserves successful members. Resume requires proof that the exact held prerequisite recovered and that the round, Approval and sequences still match.

Report the role, revision, field location, expected constraint and offending reference. A refusal at `R2 / requirements / RQ-01 / disposition / authorityRef` can explain that the selected key is unknown without guessing the intended replacement. Keep the draft accessible. Withhold advancement, writes and registration. A retry follows the stage's existing authorization.

Keep the latest applicable refusal visible during refresh. Track connectivity separately. A different proposal, decision owner or input revision retires obsolete evidence. A pending observation cannot authorize submission. On external edits preserve the local draft and require explicit reconciliation. After an interrupted write, compare recorded intent and target bytes before continuing. Stop on foreign content.

## Validation obligations

These are proposed acceptance observations. They have not been executed.

| Case | Observable result |
|---|---|
| Import all four kinds, including terminal Research | Selected fields survive round trip. Invalid downstream roles are refused. No fabricated completion. |
| Repeat the 20-owner incident with explanation, paths, pipes and example fences inside narrative | Exactly 20 intended keys resolve. A path appended to a key is refused at that field before recommendation, with and without registration. |
| Reorder entries, rename labels or translate the CLEAR message | Links resolve by ID. Rendering cannot alter approval inputs. A rewritten source file still triggers freshness checks. |
| Drop a LOCAL link, remove an external authority, mismatch a criterion or duplicate a task analysis | The corresponding package check fails independently and identifies the missing or duplicated binding. |
| Review empty and mixed Plans | Empty review succeeds when otherwise valid. Delivery fails for zero tasks. Only signed tasks can execute. |
| Give one task two acceptance references and supply evidence for the other one | The missing binding remains unproved. Shared legitimate targets reuse the same verified event. |
| Sign, then change a material authority or only an unrelated file | Material drift prevents new effects. The unrelated edit leaves the approved baseline intact. |
| Replace a failed candidate and present its predecessor's proof | Reject the old evidence. Verify the corrected member independently within signed scope. |
| Settle all-no-op, mixed and incomplete member sets | Only all-no-op terminates at V1. Mixed work retains no-op evidence in QA. An incomplete set cannot verify. |
| Lose a shared operation result or restart during a held QA round | Observe before repeating a mutation. Resume only the exact restored hold. Repeated recovery cannot duplicate settlement. |
| Inspect a completed criterion after later edits | Resolve the approved revisions and exact evidence. No inspection write, implicit patch merge or delivery. |
| Retry after provider loss, return upstream, interrupt repair, then recover twice | No stale approval, inferred consent, duplicate writes or duplicate reassessment. The explicit decision and exact revision determine recovery. |
| Poll through refusal, pending refresh, connectivity loss and replacement | Stable relevant feedback and no stale enablement. |
| Convert a clone containing signed evidence, then interrupt and restore | Original approval remains bound to original bytes. Discovery selects a single complete format. Ambiguity blocks cutover. |
