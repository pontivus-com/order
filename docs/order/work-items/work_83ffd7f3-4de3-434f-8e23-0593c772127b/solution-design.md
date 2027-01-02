<!-- Order template: change-design-v2; authority: GW-DOC-LIFECYCLE-CONTEXT-V2, GW-DOC-TECHNICAL-ARCHITECTURE-V2, GW-P1-DOD, GW-P1-FCIS, GW-P1-SOC, GW-P1-CANONICAL-OWNERSHIP, GW-P1-DRY, GW-DOC-LIFECYCLE-CONTEXT, GW-DOC-TECHNICAL-ARCHITECTURE, GW-DOC-TECHNICAL-DECISIONS, GW-DOC-CANONICAL-CONTRACTS, GW-DOC-WORK-ITEM-DOCUMENT-SYSTEM, GW-FR-096-LIFECYCLE-AUTHORITY-DISPOSITION, GW-DOC-MARKDOWN-WORKBENCH, GW-DOC-WORK-LIFECYCLE, GW-DOC-SPECIFICATION-STANDARD, GW-DOC-WORKBENCH-UX, GW-DOC-OPENCODE-INTEGRATION-V1, GW-DOC-EXECUTION-CONTROL-PLANE, GW-DOC-VALIDATION-STANDARD, GW-DOC-INSTALLATION-READINESS, GW-DOC-SYSTEM-BRIEF, GW-DOC-PRODUCT-IDENTITY, GW-DOC-WORKBENCH-COMPONENT-ARCHITECTURE, GW-FR-009-PORTABLE-WORK-ITEM-SOURCE, GW-FR-013-PORTABLE-QUEUE-RECONCILIATION, GW-FR-082-REPOSITORY-AND-DOCUMENT-CONTINUITY, GW-FR-060-PROJECT-LOCAL-WORKITEM-DOCUMENTATION, GW-FR-061-DETERMINISTIC-WORKITEM-DOCUMENT-LAYOUT, GW-FR-070-REPOSITORY-LIFECYCLE-DRAFT-REDISCOVERY, GW-FR-078-PORTABLE-WORKITEM-ARCHIVE, GW-FR-077-DIRECT-WORKITEM-TITLE-EDIT, GW-FR-011-VERSIONED-AUTHORING-SCHEMAS, GW-FR-097-STAGE-CONFORMANCE-OUTPUT-CLOSURE, GW-FR-098-READINESS-AUTHORITY-TOPOLOGY-REVIEW, GW-FR-207-PROPOSAL-AUTHORITY-BOUNDARY, GW-FR-017-SOURCE-SIGNOFF-BINDING, GW-FR-212-APPROVAL-PURITY-AND-CURRENTNESS, GW-FR-003-DURABLE-BOUNDED-EXECUTION, GW-FR-004-INDEPENDENT-VALIDATION, GW-FR-001-GOVERNED-LIFECYCLE, GW-FR-065-EXACT-SOURCE-MARKDOWN-EDITOR, GW-FR-226-WORKFLOW-CRITICAL-FEEDBACK, GW-FR-062-EXPLICIT-DOCUMENTATION-GIT-SAVE, GW-FR-063-DOCUMENTATION-GIT-STATUS, GW-FR-071-DOCUMENTATION-GIT-ELIGIBILITY, GW-FR-093-DOCUMENT-ROOT-MIGRATION-SAFETY -->

# From Work request to verified completion

**Proposed design for review · Order 0.6.0 · [Work request](work-request.md) · [Research](research.md) · [Requirements](requirements.md) · [Plan](implementation-plan.md)**

Start with [Research and the AS IS baseline](#solution-design-meta-plan). The architecture below is a provisional response to the [request](work-request.md). It changes no current format, approved package or implementation authority.

## Requirement-to-solution map

**SQLite owns the immutable JSON revisions of SOURCE, R1, R2, DESIGN, PLAN and R3.** Git owns the code baseline, project manifest and repository authority. Approval binds the selected material from both. Execution and QA consume that binding and retain evidence in their existing streams. A human decision identifies the accepted revision. Neither a later draft nor a file in the checkout can replace it.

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
| Intake and classification | JSON front matter, path, first H1 and ordered H2s | Query WorkItems by project in SQLite. The selected SOURCE revision supplies classification, title and requested outcome. |
| Evidence, root cause and human judgment | R1 sections plus run outcome | R1 carries the explanation. The existing outcome and human decision select the next phase. |
| Applicability and requirement identity | First word, pipe positions, owner cell and selected P3 declarations | R2 entries identify requirements. Project resolution proves ownership. Registration remains a separate authorized effect. |
| Solution and preservation | DESIGN prose and authority comment | Review the solution against each selected R2 obligation. Declared refs identify governing inputs. |
| Delegated execution | PLAN prose, concurrency tables and a fenced object | The signed task block owns delegation. Each R2 obligation gets an explicit disposition against that block. |
| Review, deviations and returns | R3 headings, fixed CLEAR sentence, event edits, citations and return target | Findings identify issues. The proposal owns candidate effects. Human commands authorize Advance, repair or Return independently. |
| Sign-off and replay | Committed lifecycle files, source hash, dependencies and Approval | Bind exact SQLite revisions and dependency edges alongside the independently verified Git baseline and external authority. |
| Implementation and independent validation | Signed task, role-specific runs, gate and operation evidence | Bind each delegated criterion to the task's own acceptance reference. Reuse the signed proof targets and recorded results. |
| QA, completion and inspection | Task terminal events, candidate membership, review events and WorkItem transition | Derive the current candidate from exact successful members. A historical read cannot complete a task or publish a patch. |

### Solution design meta-plan

**Evidence and decision boundary.** [R1](research.md#verdict) completed the 20-path source/ownership investigation and [compiler/AST baseline](research/code-complexity-baseline.md); [R2](requirements.md#acceptance-criteria) now identifies 37 observable obligations (24 requested outcomes and 13 affected existing owners). [Step 4](solution-design/minimum-necessary-architecture.md#step-4-disposition-and-handoff) compared five architectural alternatives and preferred extending the existing canonical core/SQLite/daemon owners rather than repairing Markdown alone or creating parallel state. **Step 5 below resolves proposed SD01–SD13 design choices**, subject to independent review and formal P2–P6 adoption. These analyses do not prove a persisted WorkItem phase decision or grant implementation rights. Steps 6–12 remain the existing integrated design, planning, readiness and delivery sequence; the goal remains minimum sufficient code and behavior.

Follow the existing WorkItem lifecycle. Each link opens the Markdown file for that step. Supporting files explain how to develop or verify the stage output. Keep decisions, material evidence references and review outcomes in their existing owners. A link alone cannot supply required package evidence. The [prior review](readiness-review.md#lifecycle-package-completeness) covers earlier inputs.

| Order | Stage and working file | Result passed forward |
|---|---|---|
| 1 | R1 · [AS IS architecture](research.md#governing-authority) | Compare governing architecture, implemented consumers and conformance gaps at a pinned revision. Separate contract obligations from implementation choices and identify unaffected capabilities. |
| 2 | R1 · [Code architecture and supporting baseline](research/code-complexity-baseline.md) | Inspect actual source for each affected responsibility: semantic ownership, producer→consumer flow, dependency direction, representations, writers, effects, recovery, independent uses and evidenced duplication/deficiency. Reconcile the 20 consumer paths and preserve existing size figures as context, not a statistical completion gate. |
| 3 | R2 · [Outcomes and preservation](requirements.md#preservation-before-simplification) | Reconcile the original 24 outcomes and 13 affected permanent P3 preservation obligations (R01–R37); identify what must survive. |
| 4 | DESIGN · [Minimum necessary architecture and code](solution-design/minimum-necessary-architecture.md) | Compare smaller sufficient alternatives before selecting any target boundary. |
| 5 | DESIGN · [SD01–SD13 decisions](#design-decisions) | Justify each proposed change or retention against the same requirements and principles. |
| 6 | DESIGN · [Integrated simplification](solution-design/integrated-simplification.md) | Challenge the combined design for duplication, hidden complexity and avoidable scope. |
| 7 | DESIGN · [AS IS → TO BE differences](solution-design/architecture-differences.md) | Hand reviewed changes, preserved behavior and proof obligations to PLAN. |
| 8 | PLAN · [Minimum implementation tasks](implementation-plan.md#exact-task-unitsdependenciesobjectives) | Derive the smallest sufficient set of steps, dependencies and assignments. |
| 9 | PLAN · [Expected additions, changes and deletions](implementation-plan/minimum-change-forecast.md) | Reconcile projected size and complexity with the proposed change surface before A4. |
| 10 | R3 · [Independent readiness and minimality review](readiness-review/minimality-review.md) | Review the exact package before sign-off and return unsupported scope to its owner. |
| 11 | Implementation · [Authorized delivery and evidence](implementation-plan/implementation-evidence.md) | After sign-off, record actual changes and preservation evidence at existing checkpoints. |
| 12 | T35 · [Independent diff reduction review](implementation-plan/diff-reduction-review.md) | Compare baseline, forecast and frozen candidate. Report removable code and explain residual complexity. |

#### Design decisions

**DESIGN Step 5 — proposed decisions, not adopted authority.** The [R1 consumer trace](research.md#affected-producerconsumer-path), [R2 acceptance matrix](requirements.md#acceptance-criteria), [minimum comparison](solution-design/minimum-necessary-architecture.md#compare-alternatives-for-each-responsibility) and current P1–P6 owners govern each row. The linked passage is this document's one detailed decision owner; the row records its consequence and decisive failure example, not a second contract. `Ready` means sufficiently specified **for independent review**. `Reviewed` requires independent evidence on these exact revisions; no row has that status. Adoption of incompatible permanent owners remains separate.

| Decision and owning passage | R2 coverage | Proposed minimum sufficient decision and decisive preservation/failure observation | Review |
|---|---|---|---|
| **SD01** · [Typed source and decode](#candidate-schema-and-identity) | R04, R08, R18, R22, R35 | **One canonical P6 role/kind union** with existing UTF-8, native JSON and Zod. At new raw lifecycle-machine JSON ingress, reject duplicate object-member names *before* parsing can discard conflicting meaning; reuse existing canonical bytes/digests for immutable storage. One bounded pure preflight, not another JSON/domain framework. | Ready |
| **SD02** · [Ownership and boundaries](#technical-requirementsarchitecture) | R01–R03, R06–R07, R10, R20–R31, R36–R37 | Assign each changed code domain **one semantic owner** under SoC/DRY. Reuse core policies, shell effects, daemon custody and browser presentation without competing interpretations. Move P3 declarations to existing pure authority resolution; perform a minimal same-layer split where a module otherwise retains independently changing concerns. Preserve separate consent, execution and QA. | Ready |
| **SD03** · [Exact identity and edition selection](#approval-identity-and-replay) | R04, R10, R13–R14, R25, R27, R29–R30 | **Close ArtifactRef variants** for pathless lifecycle revisions, project Git snapshots and retained Order sources. Equality binds selected role, revision ID, digest and exact dependency identities; immutable replay uses Approval roots and original external bytes. A→B→A with equal text must not revive old approval, and current checkout edits must not alter historical proof. | Ready |
| **SD04** · [Role-specific content](#source-and-r1) | R01, R05, R07–R09, R17–R18, R26, R28, R35 | **One SOURCE plus R1/R2/DESIGN/PLAN/R3 content family**, dispatched by the selected kind/role. Preserve the existing IDEA-only, no-STAGE-Run schema/project correction and immutable WorkItem ID/remediation origin; prevent reclassification after progression. Structure only machine decisions; retain complete human narrative. Investigation/Audit end at R1; one PLAN task definition. | Ready |
| **SD05** · [Immutable persistence and CAS](#sqlite-revision-ownership) | R01–R06, R10, R22–R23, R27, R29–R31, R36 | **Extend** existing ArtifactRef/SQLite transactions with immutable content, frozen edges and one role-head locator. An eligible IDEA-only project/schema reassignment updates the existing WorkItem projection and SOURCE head atomically after exact project/lineage guards. Reuse existing decisions/Approval; no duplicate ID, approved flag, new writer or state machine. | Ready |
| **SD06** · [Permanent authority and registration](#r2) | R09–R10, R25, R28, R30 | **Preserve** stable P3 keys, selected sources and `[refs]`, but use the exact top-level `order-requirement` comment grammar defined in [R2](#r2), recognized only as an explicit declaration next to real P3 provision text—not in examples, quotes or headings. The existing pure authority resolver checks unique key/source/digest; registration and amendments retain their guarded owner. | Ready |
| **SD07** · [Admission, publication and restart](#publication-and-interruption) | R05, R09–R10, R12, R17, R20–R22, R31, R36 | **One pure action-specific eligibility decision** over exact inputs supplies actionable recommendation, observation and command-time recheck, without converting advisory text into consent. Database-only selections/receipts commit atomically; project manifest writes use the existing guarded intent and postimage reconciliation. Restart cannot repeat consent or expose partial selection. | Ready |
| **SD08** · [Independent R3 and repair](#r3) | R09–R12, R17, R25 | **Require global, R2, task and direct-dependency review subjects; assess actual concurrency risks within PACKAGE**, without generating a subject for every independent task pair. Retain typed evidence for every finding and one full correction postimage per affected owner or lawful registration. Preserve P6 §11.2 whole-set consent, unrepairable FINDINGS, separate Advance/Return and one reassessment; no per-finding correction records. | Ready |
| **SD09** · [Approval, execution and QA](#sign-off-execution-and-terminal-evidence) | R13–R17, R25, R29, R32 | **Keep** one Approval, signed PLAN task grammar, immutable historic source closure, existing execution/run state, isolated Git candidate, independent verification and QA. Signed replay is not currentness admission. No-op, mixed, blocked and completed candidates retain distinct proof; Investigation/Audit never manufacture delivery tasks. | Ready |
| **SD10** · [Provider and feedback custody](#boundaries-outside-the-six-documents) | R08–R12, R15, R19, R28, R37 | **Retain** pinned OpenCode framing, session custody, typed final-result admission and stored Run/Event evidence; select typed revisions and captured event identities without English-header replay. Derive REVIEW/REPAIR from the current proposal as the existing daemon does; introduce no redundant action parameter, provider abstraction or authority ledger. | Ready |
| **SD11** · [Workbench editing and attention](#failure-behavior) | R02, R05–R07, R11–R14, R17–R22, R26, R31–R35, R37 | **Reuse** the existing Workbench and Markdown editor for one complete document per revision under `GW-DOC-MARKDOWN-WORKBENCH` §§5–7, 17, 19. Compare readable documents against their exact bases. Preserve navigation, dirty drafts and conflicts. The last settled action-specific refusal survives pending polls, stale responses and historical selection until newer coherent evidence supersedes it. Browser presentation cannot admit an action or silently reset a draft. | Ready |
| **SD12** · [Installation, cutover and recovery](#backup-and-restore) | R01–R03, R15, R23–R25, R30 | Reuse installer/config/database/Git custody for stopped-writer backup and isolated verified restore. Permit separate checkout-only WorkItem transfer under `GW-DOC-CANONICAL-CONTRACTS` §32. No installed converter, background migration, dual runtime or silent replacement. | I8 follow-up |
| **SD13** · [Independent verification/minimality](#validation-obligations) | R01–R37 | **Keep complete proof of each materially changed or independently required invariant**, including raw ambiguous content rejection, complete semantic review and actual recovery, with existing gates where adequate. Group redundant fixtures but never discard a distinct failure/oracle. New gate only when an acceptance proposition lacks authorized proof. Candidate cannot edit its signed proof. | Ready |

All 37 R2 entries are allocated above; the original [20 source/consumer paths](research.md#affected-producerconsumer-path) retain their own AS IS evidence. The decisive excluded alternative is an authoritative Markdown/SQLite hybrid: it creates competing selection and recovery rules and does not meet R01–R05/R30. No selected decision changes what the existing P1 owner calls a functional core, shell, daemon or Workbench. **Ready does not mean adopted, signed or independently approved.**

**Review order within DESIGN.** Apply the [minimum necessary architecture assessment](solution-design/minimum-necessary-architecture.md) to SD01–SD03 first. Use those decisions for SD04–SD06, then SD07–SD10. Close SD11 and SD12 against the resulting command, observation and recovery contracts. Develop SD13 alongside each group and close it last. A group is ready to hand off when its rows are Ready or Reviewed and every downstream input has a named owner. Return an unresolved product choice to SOURCE or R2 and an unresolved technical choice to DESIGN. No implementation step may decide either.

**Exit to delivery planning.** Reconcile the [combined design](solution-design/integrated-simplification.md) and its [differences from AS IS](solution-design/architecture-differences.md) before independent review of all rows against compatible inputs. Reopen any decision invalidated by simplification. Record actual adoption separately under [decisions required before implementation](#decisions-required-before-implementation). A completed design review alone grants no execution rights.

## Canonical owner/affected boundaries

The original inventory at `e2156b0a0058124291ca7dcde660f3fc97d9c6c2` and the wider consumer review at `cc721bfebc23d48afa6b6414a65fc6bb98fd3f5f` have identical production, script, resource and test trees. Reconcile them with the [R1 baseline](research/code-complexity-baseline.md) before relying on this forecast. The [path forecast](implementation-plan.md#assignment-and-file-custody) groups consumers for planning. The [adoption sequence](#decisions-required-before-implementation) must resolve the conflict with current product and functional authority.

| Boundary | Current evidence | Design consequence |
|---|---|---|
| Intake and catalog | `src/core/contracts.ts:444–495`, `src/core/work-item-source.ts:142–383,396–402,526–732,737–902` | Select the body schema by role, current format and source kind. Remove lifecycle path and template recognition. Preserve outcomes and provenance. |
| Storage and updates | `src/shell/sqlite.ts:82–148`, `src/daemon/work-item-source.ts`, `src/daemon/source-observation.ts`, `src/daemon/artifact-commands.ts`, `src/daemon/server.ts:1084` | Replace path reads and body writes with project-scoped revision reads and conditional commands through the single daemon writer. |
| Retired file operations | `src/shell/work-item-source.ts`, `src/daemon/work-item-documentation.ts` | Remove lifecycle scans, file watching, archive markers, Git status and staging. Archive through the existing WorkItem flag. Keep repository checks for actual Git inputs. |
| Applicability and registration | `src/core/governance.ts:371–541`, `src/daemon/registration.ts:54–81`, `src/daemon/stage-prompt.ts` | Read obligations from SQLite. Resolve permanent P3 declarations from the selected project. No WorkItem path can serve as a manifest binding. |
| Material selection and revalidation | `src/core/authority-selection.ts:327–359`, `src/daemon/authority.ts:315–360,1115–1219,1238–1256,1350–1403` | Select versioned provisions and declared refs. Get task references from the same decoded Plan used in sign-off. Replace working-tree comparisons and late dependency insertion with revision-bound context checks. Retain exact input bytes and ranges. |
| Prompt, response and replay | `src/core/provider-contract.ts`, `src/shell/opencode-turn.ts:621–659`, `src/daemon/stage-feedback.ts:154–210,320–335` | Preserve strict protocol decoding. Replace recovery by English labels with a verified selection of event identities. |
| Plan admission and execution | `src/core/execution.ts:627–695`, `src/daemon/stage.ts:282–287`, `src/daemon/stage-settlement.ts:765`, `src/shell/sqlite.ts:1219` | One Plan decoder supplies task IDs for questions, prospective coverage and signed reconstruction. Remove fence extraction. Join signed definitions to mutable task rows by Approval and Plan task ID. |
| Installation | `src/installer.ts`, `src/installer/legacy-conversion.ts`, `src/installer/legacy-codecs.ts` | Retire predecessor installation, settings conversion and discovery. Preserve current instruction refresh. Check compatibility before writable activation. |
| Review and publication | `src/core/stage-admission.ts:1321–1332,1562–1629`, `src/daemon/stage.ts:239–291`, `src/daemon/proposal-publication.ts:215–289`, `src/daemon/stage-settlement.ts:166–275` | Bind judgments to exact records. Share material checks before recommendation and at command time. Keep effect selection separate. |
| Signing and execution | `src/daemon/approval-authority.ts:396–422,984–1017,1057–1217`, `src/core/execution.ts` | Replace committed Plan reads and lifecycle rematerialization with verified SQLite revision reads. Keep Git verification for repository material. |
| Candidate proof and settlement | `src/core/candidate-verification.ts`, `src/daemon/candidate-proof.ts`, `src/daemon/qa-settlement.ts:264–482` | Pure checks consume verified evidence. The daemon obtains it and commits settlement after rechecking identity. |
| Progression and recovery | `src/core/lifecycle.ts`, `src/daemon/runtime.ts` | Use the existing transition owner on both first execution and recovery. No document-driven transition table. |
| Workbench | `ui/src/DocumentWorkspace.tsx:640`, `ui/src/ActivityWorkspace.tsx:253`, `ui/src/ReadinessWorkspace.tsx`, `ui/src/ProposalReview.tsx`, `ui/src/useWorkItemObservation.ts` | Inspect the decoded task block. Remove local Plan parsing from action admission. Render the daemon's action-specific evidence and preserve refusals through refresh. |

## Existing capability/reuse, behavior to replace, and necessary new concepts

Reuse the canonical identifiers, source classification, reference resolution, task grammar, run lineage and command semantics from `GW-DOC-CANONICAL-CONTRACTS`. Define the document variants once in the pure core. Derive static types, input schemas and allowed field choices from that owner. Renderers supply labels, order and localization. They may omit a label or change its wording without changing the value.

Keep a field when removing it would lose authored material or prevent a specific check. Discovery needs identity and version. Scope projection needs the requested outcome. Registration and coverage need obligation IDs and references. Review needs evidence of the subjects examined. Return and repair need finding IDs and exact locations. Explanations share one narrative surface per role. A new workflow engine, second task definition, per-screen DTO or document status would duplicate an existing owner.

## Technical requirements/architecture

**Code-domain ownership follows `GW-P1-SOC` and `GW-P1-DRY`**, not a file list or the I1–I8 implementation batches. `GW-DOC-TECHNICAL-ARCHITECTURE` §§5–8 governs layer boundaries and required cohesive decomposition; the table identifies only this refactoring's **existing meaning owners, separate effects and dependent consumers**. A consumer may read or recheck a canonical decision but cannot independently reinterpret or persist its meaning.

Use the existing installation-local SQLite database, WAL and single daemon mutation custody. A lifecycle revision is immutable canonical JSON with human Markdown in narrative fields; an export/rendering is never lifecycle authority. No lifecycle document is created, discovered, Git-staged or interpreted as a second current source.

| Code-domain responsibility | Canonical owner of meaning or effect | Consumers and prohibited overlap |
|---|---|---|
| Lifecycle content and identity | Existing pure P6 schema/encoding owners define role, origin, digest and immutability meaning. | SQLite, HTTP, provider and UI consume the same canonical values; no DTO family or alternate hash/codec. |
| SOURCE classification | Existing pure WorkItem-source classification policy owns kind, IDEA-only reclassification, provenance and freshness. | Daemon guards Save; SQLite stores selected SOURCE. No second parser/queue/editor policy. |
| Human lifecycle decisions | Existing pure lifecycle policy owns phase eligibility and human-decision meaning. | Daemon records and recovers decisions; model output, UI and a head change do not select phases. |
| P3 authority resolution | Existing pure governance owner interprets the selected declaration, manifest binding and edition. | Daemon registers through guarded Git shell; never infer from SOURCE, headings or R2 prose. |
| R2 requirement disposition | Existing pure R2/authority-disposition contract owns LOCAL/REFERENCE/DELTA interpretation and R2 IDs. | PLAN, review and stage prompts consume the selected obligations; no Markdown-ledger parser as authority. |
| Action-specific eligibility | Existing pure stage-admission policy owns recommendation/observation/command prerequisites for each action. | Daemon rechecks the **same rule** at settlement; UI cannot implement a second eligibility algorithm. |
| Signed PLAN definitions and coverage | Existing pure execution/task contract owns the one signed task grammar, dependency and R2-to-criterion relationship. | Approval, R3 and execution reconstruct the same tasks; no duplicate task model or scheduler. |
| R3 assessment and repair admission | Existing pure R3/stage-admission owner checks completeness, finding targets and lawful whole-set correction. Independent reviewer supplies semantic judgment. | Daemon owns consent, publication and reassessment; no per-finding correction ledger or deterministic substitute for independent judgment. |
| SQLite persistence | Existing SQLite shell owns physical revisions, edges, selected heads, constraints and readback. P6 core owns their **meaning**. | Daemon coordinates guarded writes; no second store, file synchronization or UI mutation. |
| Approval and package currentness | Existing pure Approval/package policy owns selected immutable closure, baseline and stale-material admission. | Daemon persists human Approval, separate from task progress. No browser approval state or live-PLAN substitution. |
| Execution/candidate scope | Existing pure execution/candidate policy owns task scope and protected Git-origin selection. | Daemon runs tasks, shell owns Git/workspaces; preserve distinct preflight/post-run checks using one protected-origin rule. |
| Independent verification and QA | Existing canonical validation/QA policy owns proof relevance and terminal classification; independent reviewer owns its own assessment. | Coordinator/QA use actual evidence; builder results do not substitute for independent proof or QA. |
| Provider protocol | Existing pure provider contract admits typed output; OpenCode shell alone owns framing/session effects. | Daemon consumes accepted results. No new provider framework or decoding of prompt labels as authority. |
| Run/Event evidence | Existing daemon Run/Event owner owns durable causal event identity and recovery selection; shell owns evidence I/O. | Stage, R3, Approval and browser consume those IDs/bytes, not independent event ledgers. |
| Workbench attention and editing | Existing pure workflow-observation policy owns canonical attention; browser owns local edit/dirty/presentation state only. | Daemon is the command authority. UI cannot recompute business permission or write SQLite/Git. |
| Loopback HTTP | Existing daemon transport owner parses/authenticates and forwards typed commands and observations. | Domain rules remain at their pure owners; no HTTP-specific business policy or duplicated request DTOs. |
| Installation and offline recovery | Existing installer/SQLite/Git shell owners separately own process custody, backup bytes, configuration and external-object checks; CLI is the thin operator entry. | No new backup service, configuration store, background writer or implicit consent during restore. |

**SoC acceptance:** inspect actual changed production modules for two independently changing meanings or effect boundaries; when present, make the minimum *same-layer* split rather than accumulating a catch-all. **DRY acceptance:** count semantic decision implementations and mutable fact owners, **not identical syntax**. Multiple callers legitimately recheck the **same** pure rule at observation, consent and command boundaries, while independent reviewer/QA safeguards remain distinct. A different policy calculation, duplicate mutable projection, generic forwarding facade or compatibility mutation path is nonconformant even if the source diff is smaller. Confirm dependency direction and absence of competing owners through changed producer→consumer traces, compiler-resolved imports and independent semantic review. Neither a particular filename nor an AST/LOC target establishes ownership.

## Contracts/state/data-flow changes

### Candidate schema and identity

This is proposed P6 design notation. Braces denote closed objects; unmarked fields are required, `?` permits omission, `T[]` permits zero entries and `T+` requires one or more. Reject unknown members, unsupported versions, invalid role/kind variants and duplicate **semantic entries** (requirement IDs, task IDs, refs or dependency edges) under the same canonical schemas.

**Minimum lossless JSON admission (SD01):** retain the current HTTP/provider UTF-8 framing, native JSON syntax parser, strict P6 Zod variant, `proposalContentIsExactUtf8` text round-trip and `canonicalJson`/`canonicalUtf8` storage/digest owner. **Native `JSON.parse` silently discards repeated raw object members before Zod can see them**: a provider value such as `{"kind":"LOCAL","kind":"DELTA","authorityRef":"FR-01"}` therefore cannot establish uniquely proposed authority. For the **new authoritative structured lifecycle JSON payloads only**, use one bounded *pure pre-parse member-uniqueness check* over the raw text; compare names after JSON escape decoding, including nested objects and `"id"` versus `"\\u0069d"`. Reuse native parsing for grammar and canonical Zod for meaning—no second semantic AST, JSON rewriting, external dependency, service or generalized platform-wide HTTP validator. Stored bytes are canonicalized once at write and verified against schema, canonical encoding and digest at read. The current raw parser and semantic uniqueness checks remain unchanged for unrelated inputs. Reject ambiguity before any stage choice, proposal, persistence or consent can use the payload.

- `Text` is nonblank lossless Markdown using the existing Markdown text constraints. Narrative may contain headings, tables, quoted prompts and code examples. None introduces a field.
- `Key` is a nonempty, case-sensitive string without whitespace or control characters. IDs are unique within each collection. Keys survive reordering. Never identify a row by its array position. A key rename requires updating all dependent references and fresh review. `TaskId` instead uses the exact ID from the existing signed task definition, including its validation rules.
- `Ref` is a nonempty canonical AuthorityRef. Resolve the whole key for its declared purpose under `GW-DOC-LIFECYCLE-CONTEXT`. R2 ownership uses selected project P3. Mandatory Order pins use the admitted distribution. Explicit stage and task refs use the project binding when declared, otherwise the applicable Order binding. Never strip a suffix, collapse origins or fall back from an invalid binding. `Refs` is an array of unique refs.
- A finding's `owner` identifies where resolution belongs. It grants no write permission. Only the existing edit and Return contracts select their respective targets.
- `narrative` holds human reasoning. The existing authoring questions remain prompts and review obligations under `GW-DOC-SPECIFICATION-STANDARD`. No heading, placeholder, number of paragraphs or phrase answers a machine check. Leave optional narrative absent when the structured content is sufficient.
- Names such as `WorkItemId`, `ProjectId`, `ConcernId` and `SignedTaskBlock` incorporate the corresponding existing canonical contracts. The notation introduces no aliases on the wire.

```text
SourceContent = {
  formatVersion:2, projectId:ProjectId, schemaId:WorkItemSchemaId, concernIds:ConcernId[],
  derivedFromWorkItemId?:WorkItemId, title:WorkItemTitle, body:Intake
}
OutputContent = {formatVersion:2, authorityRefs:Refs, body:OutputFor(role, source.schemaId)}
```

These are stored JSON values. The admitted `ArtifactRef` supplies stable WorkItem and role; selected SOURCE owns its `projectId`, `schemaId`, title, concerns and immutable remediation parent. The existing WorkItem carries only the **derived project/root projection**, which may change by guarded SOURCE reclassification **only for an unprogressed IDEA without a STAGE Run**. Decode SOURCE first, then choose `OutputFor` by role and the dependency-bound SOURCE `schemaId`. Reject foreign project/WorkItem identity, invalid target Project/parent/concerns, conflicting selection and unsupported kind/role. Content, SQLite schema and signed-task versions remain separate.

**One ArtifactRef union (SD03):** a lifecycle `SOURCE|R1|R2|DESIGN|PLAN|R3` member carries a revision ID, WorkItem, role and digest, with *no* repository path, Git commit, authority layer or `orderSource`. A project external member retains its exact repository path, layer/role, digest and admitted commit provenance; an Order external member additionally retains the existing `orderSource` identity and Order commit. The variants are mutually exclusive under the single P6 schema, without inventing a duplicate origin or document identity field. Purpose-specific readers distinguish live head selection from approved historical material; an ID with matching bytes but the wrong role, source revision, dependency edge or origin cannot be substituted.

### SQLite revision ownership

Extend the existing `ArtifactRef` and SQLite writer under their current P6 owners. Two independent facts are missing today: **immutable lifecycle content** and **the current selected role revision**. Use one content row per existing ArtifactRef ID and one head locator per WorkItem/role; neither is a new semantic object or workflow state. The content row can close/seal all dependency edges in the same transaction, whereas inlining a mutable body/`sealed` flag in shared external `artifactRefs` adds a second write phase and couples unrelated Git material to lifecycle payload. Do not add document IDs, counters, caches, status flags, services or separate selection history. The single current writer must prove read-back and graph immutability.

| Storage | Key and rule |
|---|---|
| `workItems` | Retain immutable WorkItem ID, remediation parent/origin, creation time, archive flag and lifecycle state. Project association and derived repository root are stable **after IDEA progression or any STAGE Run**; before that, an explicitly permitted source reclassification can update them with the selected SOURCE inside the existing guarded transaction. Read title, kind/schema and concerns through SOURCE; no second writable copy. |
| `artifactRefs` | Reuse `ArtifactRefId` as the immutable revision ID. Add SOURCE to the lifecycle roles. Each such row has WorkItem, role and SHA-256 of content. Require path, Git commit, authority layer and Order source metadata to be absent for these rows. Keep origin-specific constraints for manifest, governance and other external artifacts. Never invent a repository path for a database value. |
| `artifactContents` | One `artifactRefId` primary key referencing `artifactRefs.id`, optional `baseArtifactRefId` for edit ancestry, non-null canonical `contentJson` TEXT with JSON validity enforced. Exactly one content row belongs to each complete lifecycle reference, none to external references. Existing shell-only write admission and database immutability constraints forbid UPDATE/DELETE of accepted content or its frozen dependency edges. |
| `artifactDependencies` | Record every material input selected by the owning stage's context resolver, including SOURCE, upstream outputs and applicable external material. Require exact set equality, correct role direction and an acyclic closure with one revision per required lifecycle role. SOURCE has no upstream lifecycle dependency. |
| `lifecycleHeads` | Replace the path-based `workItemSources` row with one current selection per `(workItemId, role)`. Reference the unique `(workItemId, role, id)` tuple on `artifactRefs` through a composite foreign key. SOURCE is mandatory at creation. No row means no saved output for that role. This is a locator, never proof of human acceptance. |
| Existing proposal, decision, run and review streams | Retain authorship, ordering, supersession and human effects here. Lifecycle proposals and edit members reference immutable candidate revisions. Resolve each base from that revision. Keep raw provider output as evidence only. No second editable JSON payload or mutable approved flag. |
| `approvals` and `executionTasks` | Retain PLAN and R3 root references. Bind SOURCE by its unique closure member and verify the existing source digest. Keep mutable task progress separate from the approved definitions. |

At admission, reject malformed and duplicate members before parsing can discard them. Validate the closed variant in core and encode once with `canonicalUtf8`. The shell computes the digest over those exact bytes and stores the corresponding UTF-8 text. Verify readback, schema, canonical encoding and digest before use. SQL validity alone cannot establish conformance. Compare revision identity as well as digest because identical text can depend on different upstream revisions.

The existing single SQLite writer inserts a revision reference, **its complete validated material dependencies**, and its content row in one transaction; final content presence closes the graph. Require role/work-item equality, uniqueness of each required upstream role, acyclicity, exact dependency set and immutable content/edge constraints before commit. Prohibit any subsequent edge insertion, update, replacement or deletion on that revision at the persistence boundary. `lifecycleHeads` selects one candidate per WorkItem/role using guarded compare-and-select against the expected head **and its upstream material selection**; it is neither an acceptance receipt nor independent stage state. A failed insert/guard rolls back the whole candidate and leaves existing heads, history and decisions untouched. Later conformance evidence refers to the frozen graph or requires a new revision, even when text is unchanged.

### Create, edit and select

1. Create the WorkItem, SOURCE reference, content and SOURCE selection in one transaction. A project query lists its database WorkItems. Opening a clone alone creates none. A null base requires no existing head. Otherwise the base must be the selected revision of the same WorkItem and role. Follow base references for edit history only; competing proposals may share a base. Proposal supersession stays in RunEvents. A predecessor is not a material dependency just because it was edited.
2. An edit submits the expected base ArtifactRefId or explicit absence for a first output. Read heads, material and Run/decision sequences in one consistent snapshot. For SOURCE the current SOURCE is the edit base; for outputs also bind current SOURCE/upstream context. **Before any change to SOURCE `schemaId` or `projectId`**, the existing pure source-classification owner must prove stage `IDEA`, no historical `STAGE` Run, stable WorkItem ID and `derivedFromWorkItemId`, valid selected kind/target Project/concerns and same-project completed parent for a linked remediation. Re-resolve the proposed Project to exactly one configured repository/root and forbid duplicate WorkItem membership; no path migration is involved. After releasing the snapshot, recheck all conditions under existing WorkItem/old-and-target-Project custody and one SQLite transaction, then update the existing `workItems` Project/root projection, insert the immutable SOURCE revision and move its SOURCE head **atomically**. The new selection must match the new Project; earlier immutable SOURCE revisions retain **their original** Project attribution and are inspectable only through the existing original-Project access/retained-history guards, never selected as current material for a different project. A failed guard rolls back all changes. Later classification edits refuse as `SOURCE_RECLASSIFICATION_BLOCKED` without changing the earlier WorkItem or proof. No independent reclassification store, hidden Return or inferred human decision.
3. For an authorized direct save move the selected head in that transaction. For a proposal retain the candidate under its event without moving the head. Return the exact revision for preview. Human acceptance selects only the reviewed candidate under the same guards. Never infer acceptance from insertion order, timestamp or a head change.
4. A changed selected input invalidates dependent currentness through the existing lifecycle owner. Preserve the last saved heads as edit bases, with their revisions and receipts. A stale head cannot supply current evidence. A pending suggestion or unsaved browser edit cannot change the selected source. Revalidation against changed inputs creates a new reference and edge set even when the content digest is identical.

Use the existing authenticated WorkItem and artifact command boundary. Reads name the WorkItem and exact revision. Before returning content, verify project access, ownership and role. Lifecycle proposal targets, Save, Return, edit bases, comparisons and citations use the admitted revision identity wherever a path formerly identified a lifecycle document. Preserve the original role, hash, lineage and sequence checks. A new target requires explicit absence. A governance target still requires a repository path and exact base. Never interpret a database ID as a path or accept a client-supplied digest as proof.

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
| LOCAL | Check that no selected owner already covers the obligation. Keep it private. Project reuse requires an explicitly adopted declaration in a selected project P3 source and a valid manifest binding. Never expose a database revision as a project path. |

**Explicit permanent P3 declaration ownership (SD06).** `GW-DOC-CANONICAL-CONTRACTS` §37.2 requires one **declared** stable key in selected project P3 bytes as well as the matching `[refs]` path; `core/work-item-source.ts:669–681` instead infers keys from display headings. At coordinated P3/P6 adoption use **one exact, standalone, column-zero HTML comment** directly after the provision section's document-level ATX heading (any admitted level, normally `###`) and before its first substantive paragraph: `<!-- order-requirement:FR-01 -->`. The complete physical line must match `^<!-- order-requirement:([A-Za-z][A-Za-z0-9._:-]*) -->$` (LF, no trailing spaces); its captured key must also equal one selected `AuthorityRef` binding. A single blank line between the marker and following nonempty provision paragraph is permitted. Parse with the **existing syntax-aware Markdown block owner**, recognizing a comment only as a top-level block in an actual provision section; reject occurrences inside fenced/indented code, blockquotes, lists, nested HTML, escaped prose or illustrative content. The next nonblank top-level block in that section must be substantive requirement text; a heading, another marker or the end of the section is not sufficient. The heading's **text is never the key**: display changes do not change the declaration. Reject two markers for the same key, ambiguous/multiple source owners, shadow/unselected sources, malformed placement and mismatched source digest. Do not recognize a marker in a quoted demonstration as authority or fall back to heading/ledger parsing. Move this distinct P3 declaration interpretation into the **existing pure authority resolver**; keep registered keys, `[refs]`, versioned source selection and Order distribution ranges. Update the genuinely selected live P3 source editions through their governing owner at adoption, not in the implementation task. No second registry or unrelated P3 document is introduced.

For a missing binding, reuse `registrationRequest` on an eligible R2 proposal or R3 repair set **only when the stable declaration already exists in the selected source**; include its exact source digest. Resolve the prospective manifest and revision dependencies, guard the manifest preimage, and atomically settle the registered effect under the existing publication receipt. R2's JSON revision cannot itself be a permanent P3 declaration. Reject collisions, remapping, removal or a stale/foreign source. R2 REFERENCE and DELTA remain dependent on the **adopted** owner; LOCAL stays private until explicit P3 adoption. Neither registering a key nor editing R2 prose applies a proposed DELTA to permanent authority.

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

Use the existing signed task block unchanged for task definitions, authority references and acceptance gates; narrative retains rationale and planning tradeoffs. The **coverage relation** connects individual R2 obligation IDs to the applicable existing signed task/criterion pair (or an explicitly reviewed no-delivery disposition). Task `authorityRefs` alone cannot distinguish two obligations sharing one permanent P3 owner; `acceptanceRefs` alone do not name an R2 obligation. This narrow relationship is necessary for the requested reverse criterion trace, but it owns no new task, gate, evidence, acceptance result or proof index. Do not duplicate signed task definitions or create a second P7 execution plan.

The pure coverage check has three independent obligations.

1. The set of coverage keys must equal the selected R2 IDs, each exactly once. Missing, extra or repeated rows fail. A document-only row cannot have bindings. A delegated row cannot have an empty list or repeated pair.
2. Form the set of all `(task.id, acceptanceRef)` pairs from the block. The union of delegated bindings must equal this set. Multiple obligations can legitimately share one pair. A pair on a different task gives no credit. Each external delegated obligation needs its owner in the union of authority and acceptance refs of its linked tasks. Independently retain §37.4 coverage of all external owners using PLAN authorityRefs for empty blocks and the task refs for nonempty blocks.
3. Resolve each acceptance reference and its proof through the existing task and material owners. At signing use the selected database closure and verified repository baseline. At verification use the exact signed targets. Never manufacture a signed criterion from an R2 ID. If an intended delivery has no eligible binding, return it to its owner for resolution.

Document-only marks a proposed scope decision. R3 challenges it against SOURCE and checks each binding's meaning. An empty block cannot authorize delivery. For mixed plans a false document-only declaration or a real but unrelated binding is a substantive finding. Neither set equality nor a nonblank reason proves intent.

### R3

```text
Finding = {id:Key, owner:"SOURCE"|"R1"|"R2"|"DESIGN"|"PLAN"|
                         "EXTERNAL_AUTHORITY"|"HUMAN_DECISION", explanation:Text,
           evidence: {kind:"TEXT", locations:Location+}
                   | {kind:"STRUCTURAL", target:OwnedTarget}}
OwnedTarget = {owner:Finding.owner, key:Key, field?:DeclaredField}
Subject = {kind:"AUTHORITY"|"SCOPE"|"PACKAGE"}
        | {kind:"REQUIREMENT", requirementId:Key}
        | {kind:"TASK", taskId:TaskId}
        | {kind:"EDGE", taskId:TaskId, prerequisiteId:TaskId}
Check = {subjects:Subject+, evidence:Text, findingIds:Key[]}
Review = {checks:Check+, findings:Finding[], narrative?:Text}
```

**Complete independent semantic review (SD08).** The daemon selects the exact Work request, R1/R2/DESIGN/PLAN, signed task graph, authority and proof before R3. The pure core derives one required subject set for AUTHORITY, SCOPE, PACKAGE, each R2 ID, each signed task and each direct dependency; reviewer, typed admission and Workbench consume those identities. No mandatory PAIR subject or enumeration of all independent task combinations is introduced. The PACKAGE assessment must substantively examine **material concurrency risks** in the actual plan, including shared approved baselines, effects and evidence where tasks may overlap; relevant defects become ordinary typed findings against their real owner/task. A plan without tasks still requires global/R2 checks. Related evidence may be grouped, but no mandatory subject or material risk may be silently omitted.

| Required subject | Distinct independent semantic question |
|---|---|
| AUTHORITY | Are the selected applicable P1–P7 owners unique, current and consistent? |
| SCOPE | Does the Work request justify all intended changes, preserved behavior and exclusions, in both directions? |
| PACKAGE | Are R1 facts, solution, tasks, evidence and recovery coherent and minimal, including material shared-effect or baseline risks where work can overlap? |
| Each R2 ID | Does this exact outcome have an adequate design, explicit no-code or task coverage, and fit-for-purpose proof? |
| Each signed TASK | Are its objective, scope, exclusions, authority/acceptance references, gates and effect ownership justified by actual R2 obligations? |
| Each direct EDGE | Is the declared prerequisite semantically necessary and sufficient, not merely DAG-valid? |

Signed-task validators establish *mechanical* identity, dependencies, references and gates; they cannot prove semantic relevance, unnecessary work, overlooked concurrency conflicts or adequate verification. Each task and direct dependency receives independent semantic scrutiny; PACKAGE review must challenge actual shared effects and baseline assumptions, **not merely assert safety**. This is advisory professional review, not a second scheduler, automatic pair enumeration, inferred execution permission, additional test requirement or fixed generation budget.

Require each selected subject exactly once across Check groups; groups may cite one finding where the same defect affects several. Each uniquely identified finding has **one typed evidence variant**: `TEXT` carries one or more exact locations of the defect in admitted editable R1–PLAN content; `STRUCTURAL` names one existing owner/key and an optional schema-declared field where a requirement, reference, decision or proof is omitted or invalid and no truthful character span exists. The finding's resolution owner and evidence target must agree. Every finding ID occurs in at least one Check; reject orphan, foreign or duplicate IDs, stale bases and invalid owner/field/key combinations. Only a complete assessment with zero findings may be CLEAR. Complete FINDINGS remain valid even when no authorized correction exists; content validation is not semantic approval. At P6 adoption replace §11.2's legacy rule that every FINDINGS assessment must include an editable change or registration: **review completeness is independent of repairability**. Retain §11.2's one full postimage per editable owner, whole-set consent and one reassessment *only when lawful correction is actually offered*.

**Keep review completeness separate from correction eligibility.** For **each** consented finding, resolve its `TEXT` locations to the exact selected immutable base or its `STRUCTURAL` target to the canonical R2/task/authority decision owner. Project every finding to the **one full postimage per affected editable owner** (or a separately authorized §37.2 registration) already carried in the R3 proposal; require that every cited string changes and that each machine-checkable missing/invalid declaration or reference passes its existing validator on the **combined prospective package**. Multiple findings may share one owner-level replacement; do not generate per-finding correction records, separate intents or a second finding-to-edit store (`GW-DOC-CANONICAL-CONTRACTS` §11.2). A source/external-authority/human-decision finding, a missing lawful replacement, or an unproved structural repair makes whole-set `Accept findings` unavailable, **without dropping the finding**. Satisfying mechanical coverage never establishes semantic adequacy: exactly one subsequent independent R3 reassessment examines the repaired package. Human Return, revision and Advance retain separate admissions and no implicit consent.

| Finding owner | Authorized resolution |
|---|---|
| R1, R2, DESIGN or PLAN | Guarded revision-specific edit, eligible Return and, where truly needed, separate P3 registration. |
| SOURCE | Explicit human originating-intent edit; downstream freshness invalidates affected outputs. |
| EXTERNAL_AUTHORITY | Existing permanent authority owner and separately authorized amendment; never hidden R3 rewriting. |
| HUMAN_DECISION | The existing exact human input/phase command; no inferred consent. |

### Citation identity

Preserve the existing source-hash and human prerequisite-question identity. An R3 scope deviation must identify **the actual editable text in the exact offered immutable base**, including task scope or exclusion where that is the defect. Limiting citations to a narrative, R2 statement or task objective would leave otherwise correctable scope faults unaddressable and encourage unrelated edits.

```text
Location = {owner:"R1"|"R2"|"DESIGN"|"PLAN",
            artifactRefId:ArtifactRefId, baseSha256:Sha256,
            path:Segment+, start:integer, end:integer}
Segment = {field:DeclaredTextOrContainerField}
        | {requirementId:Key} | {taskId:TaskId}
        | {acceptanceRef:Ref} | {member:UniqueScalar}
```

This is a **closed schema-derived locator**, not arbitrary JSONPath: each field must be declared for the selected role and at its actual path in the admitted P6 variant; collection members are located only through validated stable IDs or unique canonical scalar values, never array position, display headings, generic string search or reflection over unchecked objects. The existing pure R2 and signed-task owners resolve requirement, task, scope/exclusion, acceptance/proof and coverage fields to a *single authored string* (including PLAN's `coverage.reason` and signed-task objective/scope/exclusion values where applicable). Only an actual textual scope deviation uses a quotation. Invalid structured references or absent material yield exact typed diagnostics and an independent R3 finding, never a fabricated quote.

Check a nonblank half-open UTF-16 span in the resolved base string, `0 <= start < end <= length`, without cutting a surrogate pair. Resolve it again against the exact consented base; for **each** `TEXT` finding require its cited value to change in the corresponding owner-level postimage. `STRUCTURAL` findings use the closed `OwnedTarget` and existing owner-specific predicates, never a fabricated offset or generic JSONPath. Reject ambiguous targets and unaccounted finding IDs before whole-set consent; semantic repair is still judged by independent reassessment. Revision identity, digest and owner prevent substitution of another string with equal words; no second document tree, correction ledger or persistence index is introduced.

### Authoring and Readiness

**One action-specific pure admission decision (SD07).** For the *same selected revisions, authority and proposed action*, the core computes the same actionable eligibility and typed blocker for proposal observation, an actionable recommendation and daemon command. In particular, R2 validation runs whether or not a registration effect was requested; a rejected R2 must not be described as eligible to Advance. Advisory legal/technical findings may still be reported without promising executable admission. `REVIEW` (ordinary R3 assessment), `REPAIR` (whole-set findings correction), Advance and Return retain different prerequisites and effect boundaries. The daemon recomputes against fresh selected inputs and current decision/run sequences before any write; an observation is never a capability. Preserve the existing guards rather than implement a second state machine or hide refusals.

| Action | Inputs to the shared checks | Authorized consequence |
|---|---|---|
| Create or revise | Match the submitted variant to its WorkItem, role, expected base and selected upstream revisions. Validate references and scope, including R2 without registration. | Preserve evidence. Withhold an acceptance recommendation on failure. A draft alone cannot advance. |
| Advance R1 through PLAN | Check the exact proposal or eligible artifact, human-selected outcome, decision epoch and dependencies. Evaluate R2 additions against the prospective manifest. Validate Plan for review. | Publish the selected output and only explicitly authorized registration. Follow the existing kind-specific transition, including early terminal outcomes. |
| Review R3 | Evaluate the selected package using the subject check above. Check citations against their actual bases. A finding outside the edit roles needs no fabricated edit citation. | Admit a complete FINDINGS review even without a repair. Reject contradictory input and CLEAR with repairs. Retain proposed edits and registration requests only on the immutable proposal. |
| Advance R3 | Require the current settled assessment and current package under delivery checks. A proposed repair cannot fill a missing task. A superseded assessment or unadmitted revision cannot qualify. | Select only the review and reach sign-off. A live conversation and writable repair targets are unnecessary. |
| Accept findings | Require the whole revision to be repairable, current OPEN interaction, no outstanding question and exact consent. Check the prospective set, including eligible registration, original citations, unchanged dependents and write guards. | Refuse before publication if one finding cannot be resolved. Select all consented revisions together, including required revalidations. Retire the assessment and authorize one independent review. |
| Return or revise | Bind the human action to the current owner and sequence. Resolve affected dependencies with the existing lifecycle rules. | Preserve prior evidence. Recompute currency before using any downstream output. Never infer acceptance from a replacement. |

Keep `StageCompletion`, `StageDecision`, WorkItem decisions, revalidation receipts and repair consent in their existing streams. Replay proposal supersession, run lineage and human decisions there. A reviewer may challenge a requirement or task. Only its owning document can change it. Readiness evaluates the proposed package before execution. QA verifies evidence from actual execution.

### Publication and interruption

R3 assesses the original package. Prepare any repair separately in R1, R2, DESIGN, PLAN order using the same context resolver over the prospective selections. For each role, keep the reviewed head as the edit base and use the proposed upstream revisions as material inputs. Reuse an unchanged revision only if its context still matches. Include required revalidations in the preview even when their text is identical. Bind consent to the exact bases, replacements, revalidations and registration effect. Recompute the prospective graph at acceptance and refuse any difference. Never redirect the original assessment to the repaired package.

For database-only publication use one SQLite transaction. Recheck the expected selections, proposal identity, consent digest and decision and event sequences. Select all reviewed revisions together, record the human decision or repair receipt, invalidate affected downstream selections for use and record the resulting lifecycle transition. For repair, the durable receipt entitles one reassessment. Start it after commit. On restart use that receipt and existing run lineage to resume or start only an outstanding assessment. A failure before commit leaves the old selections intact. After commit a retry returns the recorded result for identical consent or rejects a stale command.

A manifest registration or permanent authority amendment also affects the repository. SQLite cannot roll back a file write. Keep the existing guarded publication intent for those actions only.

1. Under repository and WorkItem custody, verify the expected base, selected revisions and human decision. Persist the authorized intent, candidate IDs, effect targets and exact preimage and postimage evidence. Exclude competing changes to those inputs until settlement.
2. Perform the guarded file operation outside the transaction. Verify the result by readback. While intent is outstanding, expose pending recovery and prevent dependent advancement. No partial lifecycle selection is visible.
3. Finalize the receipt and all database selections atomically after rechecking custody. On interruption resume from the exact preimage or settle an already verified postimage against the durable intent. Stop on foreign bytes or missing proof. File contents alone never establish consent.

### Approval identity and replay

The existing Approval remains the sole sign-off. Resolve its PLAN and R3 references to the exact selected SQLite revisions. Require R3 to depend on that PLAN and the combined closure to contain exactly the current SOURCE, R1, R2, DESIGN, PLAN and R3. Verify every reachable content digest, immutable dependency edge, applicable external reference and signed task binding. Retain the applicable Order distribution selections. Never rematerialize database revisions as Git artifacts.

Replace the §6 hash input for this format with the following closed projection. Compute `packageHash = SHA256(canonicalUtf8(Package))` using the existing digest encoding. Derive it on demand from the verified graph.

```text
Package = {workItemId:WorkItemId, baselineCommit:GitCommit,
           lifecycle:Member+, materialArtifacts:SignedExternal[]}
Member = {artifactRefId:ArtifactRefId, role:LifecycleRole, sha256:Sha256,
          dependencies:Target[]}
Target = {artifactRefId:ArtifactRefId}
       | {repositoryPath:RepositoryPath, role:ArtifactRole, authorityLayer:AuthorityLayer|null}
       | {origin:"ORDER", ref:Ref, role:ArtifactRole, authorityLayer:AuthorityLayer}
```

Emit exactly one member in each of SOURCE, R1, R2, DESIGN, PLAN, R3 order. Match the SOURCE digest and PLAN/R3 IDs to Approval. `SignedExternal` is the unchanged §6 signed projection for project or Order material. Emit each external identity once, project first by path, role and layer, then Order by ref, role and layer. Compare strings lexically by UTF-16 code unit with null before strings. Order each member's direct targets by their position in the combined lifecycle then external sequence. Reject duplicate edges, conflicting identities, unreachable or missing members and unresolved targets. Exclude edit ancestry, heads and external or edge row IDs. No second package or task snapshot is persisted.

For project files only, replace the §§5–6 non-null commit equality rule. A reviewed reference retains its original `gitCommit`, including null or a different earlier commit. That field records provenance. Approval alone binds the execution baseline. Under repository custody re-resolve the manifest, declarations, governance and verification material at that commit. Require exact path, role, layer, selected identity and byte digest for every reviewed project member, plus current working material consistent with that selection. Reject absent, uncommitted-only, remapped or changed material. Do not rewrite references, copy the graph or substitute the project commit for an Order distribution commit.

Require the displayed hash to equal the recomputed hash. In one transaction recheck the reviewed selection and sequences, persist Approval with its actor and timestamp, materialize task rows and cross the execution boundary. Reject any intervening change. Before further effects verify freshness.

For replay and inspection, start at the Approval roots and recompute the package hash from retained material against the recorded baseline. Apply the same graph and content checks without requiring today's heads. A missing or corrupt revision or hash mismatch makes proof unavailable. Never substitute a live head, a rendered document or a similarly named file.

### Sign-off, execution and terminal evidence

The following handoffs consume `GW-DOC-WORK-LIFECYCLE` §§2–6, `GW-DOC-EXECUTION-CONTROL-PLANE`, `GW-DOC-VALIDATION-STANDARD` and `GW-DOC-CANONICAL-CONTRACTS` §§6–10, 12–13, 17, 21, 23, 38 and 40. No additional execution, QA or completion file is introduced.

| Handoff | Existing owner and identity | Integration with the proposed records |
|---|---|---|
| Approval → execution | Signed Plan task ID under that Approval, materialized ExecutionTask ID and admitted Run | Load the task block through the approved SQLite PLAN reference. Use its scope, exclusions, dependencies, gates and operations in the isolated checkout of the approved Git baseline. Supply reviewed inputs from the pinned closure to the provider without giving the checkout database access. |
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

### Why immutable revisions in SQLite

Order already coordinates human decisions, task state and evidence through one SQLite writer. Storing lifecycle content there lets a decision select several exact revisions in one commit. A mutable JSON column per stage would lose the reviewed version. One WorkItem-wide JSON value would couple unrelated edits. Mirroring editable files would reintroduce conflicting owners. Reuse the existing ArtifactRef and dependency graph so the workbench, approval and execution read the same material.

This deliberately gives up clone-only recovery and editing lifecycle state through a text editor. Git diffs still describe code and permanent authority. The workbench provides lifecycle history, comparisons and source inspection. Recovery requires a consistent database backup plus the external material it references.

### Boundaries outside the six documents

| Concern | Chosen integration | Failure rule |
|---|---|---|
| Selected project P3 | The project source owner supplies explicit declarations in the selected repository edition. The manifest resolver owns source selection and key-to-path bindings. Requirements in the R2 JSON consume project keys and cannot act as repository declarations. | Reject missing, ambiguous or foreign declarations and any attempt to register an artifact ID, export or database location as a project path. |
| Order provisions | The Order distribution producer carries the edition's selections in the existing `OrderAuthorityCatalog`. Apply its owner version, conditional defaults and exclusions through the existing selector. Retain the resulting `OrderAuthoritySource` on the selected ArtifactRef. | Reject mismatched editions, paths, digests and ranges. Never use a project alias to replace a mandatory Order pin. |
| Feedback custody | In existing prepared-request/Run evidence bind the ordered causal and durable `RunEvent` IDs, selected revision IDs, action and exact request digest. Replay verifies identity, source bytes, chronology and permitted lineage from persisted events, not by scanning English section headings. | Missing, mismatched or foreign evidence blocks reuse; translating prompt labels cannot silently alter the event selection. |
| Provider transport | Keep explicit framing and complete-batch rejection in `src/shell/opencode-turn.ts`. In `src/core/provider-contract.ts:261–320` offer admitted roles, base revisions and citation fields. The daemon supplies selected content, validates the returned bodies and derives the review result. Bind events to stored revisions. | Reject duplicate owners, invented targets, partial bodies and contradictory control events. A correction turn still requires FINDINGS. Never expose the SQLite location or permit provider writes to it. |
| Eligibility and polling | The existing `observeProposalAdoptionEligibility` already derives REVIEW versus REPAIR from the exact current proposal's role and R3 result (`stage-settlement.ts:226–238`). Preserve this derivation and the proposal ID/Run/sequence query key; return the current event or a typed refusal. Workbench Advance and R3 Accept findings retain separate owners and checks. | Stale proposal, Run sequence and unsupported repair are refused. No new query `action` field, second endpoint or client-side workflow authority is justified. |

### Edition selection and freshness

The edition index is a transient lookup owned by the existing core authority resolver under `GW-DOC-LIFECYCLE-CONTEXT` and `GW-DOC-CANONICAL-CONTRACTS` §§5, 14, 37.1–37.2 and 39. It has no independent file, registry, identifier or mutation path. The project and Order carriers above remain separate. Only their validation of exact bytes and ranges is shared.

Resolve the purpose and origin first. Derive the lookup from the selected artifact bytes and their verified digest. For a project declaration, use the explicit key and declaration location in those bytes. For Order, match the admitted catalog entry by exact ref, owner version, repository path, layer and source digest. Validate nonempty half-open UTF-8 byte spans at scalar boundaries within that edition. Preserve sorted, coalesced Order ranges. No search by heading, label or remembered path can repair a mismatch.

Re-resolve at observation, adoption and sign-off against the applicable inputs. A changed binding, selected source, digest, applicable range or default selection invalidates dependent projections even when the key is unchanged. Use the existing dependency and approval freshness checks before further effects. Never allow a cached lookup to supply missing evidence.

## Compatibility/preservation

### Clean cutover

Ship one current lifecycle schema/content decoder per role. Retire lifecycle directory and format selection, productive rediscovery, predecessor installer takeover, settings codecs and conversion packaging. Move the current v3 shipped instruction refresh to the existing settings owner before releasing its last caller. Retain valid settings, private accounts, rollback custody, database safety and project Git recovery. Incompatible state fails before writable activation.

Only the [I8.4 checkout tool](implementation-plan.md#i84--build-one-offline-workitem-migrator) may map predecessor WorkItems under `GW-DOC-CANONICAL-CONTRACTS` §32. Keep readers private to that tool. Reuse current validation and revision storage in offline staging. Preview source identity and conflicts, recheck under exclusive custody, and verify every mapped item through current readback before publishing the inactive backup. Preserve original evidence separately. Require explicit restore below. No invocation from installation, daemon, application CLI or browser.

**Sequential cutover (AD-01).** This design-only WorkItem never signs or executes itself. Under A1–A4 the pre-cutover delivery WorkItem uses its own committed Git-native PLAN, accepted authority, selected immutable manifest and gates, independent proof and explicit human Approval. No candidate may change its own authorizing package or proof. Unavailable signability blocks the original delivery under A4. Verify and integrate before replacing the runtime. Stop the prior writer and settle pending effects. Preserve original state and Approvals as read-only history. Activate exactly one operator-selected fresh or separately verified restored SQLite root. Historical consent never becomes current authorization. Subsequent updates use the successor's own SQLite sign-off.

### Backup and restore

**Operator interface (SD12; future I8 change, unavailable in the current CLI).** Add exactly two offline commands to the **existing** `order` CLI and shell/installer state-root owner, without a separate backup service:

```text
order backup --destination <new-absolute-bundle-directory>
order restore --bundle <absolute-bundle-directory> --state-root <new-absolute-state-root>
```

`backup` reads only the installation's currently resolved state root (`PONTIVUS_ORDER_STATE_ROOT` or its current default); `restore` uses **only** the explicit target root, never an implicit live default. Reject unknown/repeated flags, relative or noncanonical paths, symlinks, overlapping source/target/repository paths, an existing/nonempty destination, unsupported local filesystem, insufficient permissions and a live or unproved writer. The operator stops the existing service first; the command must independently prove service/process stoppage and exclusive existing state-root custody before accessing its contents. Reuse installed Bun/SQLite and the existing installer database/evidence/Git effect owners. For a populated source root, call `claimInstallerStateRootCustody` with the **proved stopped predecessor** from the existing service-settlement owner; `claimStateRootCustody` alone cannot override a same-boot `OWNED` record. For a brand-new empty restore root, use the ordinary new-root custody law. Refuse on unproved predecessor custody, rather than inventing a lock bypass.

**Backup:** Under quiescent custody, refuse unresolved external publication intents unless their complete original intent/preimage/postimage and recovery evidence can be retained and independently checked. Exclusively create a private (0700) bundle directory, then produce a **consistent SQLite snapshot with committed WAL transactions** using the installed SQLite backup mechanism or `VACUUM INTO`; do not copy a live database file while ignoring its WAL. Retain the matching Run/evidence files, required referenced candidate/workspace and patch material, configured Project and account state under their existing private permissions, retained Order authority bytes and the **actual Git objects/commits required by signed history** (a repository archive/bundle is sufficient only if each required object is proved present; ref tips alone are insufficient). Write one immutable offline inventory with format/version, exact source state-root/Project/repository/Order-edition identities, safe member paths and SHA-256/readback for every retained member. Mark and report **COMPLETE** only after verifying the full bundle; failure leaves a clearly incomplete bundle with nonzero exit and never mutates the original root. The inventory is backup integrity evidence, not another productive authority.

**Restore:** Require an explicitly supplied, newly empty, private target state root on a supported local filesystem; the selected original installation must remain stopped, and no existing root is overwritten. Under the existing target-root custody, read and validate the complete bundle inventory and all bytes **before** enabling service use. Restore database, configuration/account custody, evidence and required Git/Order/candidate material into the isolated root; prove schema/version, foreign keys, SQLite integrity, immutable content/dependency digests, approval/SOURCE/PLAN/R3/task reconstruction, RunEvents, evidence hashes, Project association and exact referenced external objects. Missing, foreign, stale or uncertain evidence/intent refuses nonzero with the target unactivated; it must not become an empty replacement or a clone-discovered queue. On verified success, release custody and report the new root; the operator explicitly configures/starts the service against that root. Existing daemon recovery then reconciles any retained pending intent against its original guarded pre/postimage, **never** replaying consent. Verify a full backup→restore in an isolated root and a missing-object refusal before relying on SQLite-only recovery. Preserve predecessor roots/history and independent installer/Git safeguards; no scheduler, cloud sync, converter, new persistence model or automatic service switch is authorized.

Historical inspection within this schema follows the original Approval and retained inputs. Missing proof is unavailable. Never use the current catalog or working tree as a historical substitute.

### Decisions required before implementation

The WorkItem specifies the desired outcome. Current owners remain binding until formal adoption. Resolve the following decisions in order and publish the aligned authorities together. A lower layer cannot waive a conflicting requirement.

| Order | Canonical owner | Required disposition |
|---|---|---|
| P2 product boundary | `GW-DOC-PRODUCT-IDENTITY` and `GW-DOC-SYSTEM-BRIEF` §4 | Retire operator-triggered lifecycle document commits and clone-only queue recovery. Keep Git authority over project material. Retain predecessor evidence outside the new runtime under [clean cutover](#clean-cutover). |
| P3 source and queue | `GW-DOC-WORK-ITEM-DOCUMENT-SYSTEM` §§5–12 | Replace `GW-FR-009-PORTABLE-WORK-ITEM-SOURCE` and `GW-FR-013-PORTABLE-QUEUE-RECONCILIATION` at their owner. Retire repository paths, deterministic file layout, draft discovery and archive markers. Rebind identity, classification, title, archive state, freshness, conformance and sign-off to the [storage owners](#sqlite-revision-ownership). |
| P3 authoring and progression | `GW-DOC-WORK-ITEM-DOCUMENT-SYSTEM`, `GW-DOC-MARKDOWN-WORKBENCH`, `GW-DOC-WORKBENCH-UX`, `GW-DOC-SPECIFICATION-STANDARD`, `GW-DOC-LIFECYCLE-CONTEXT` and `GW-DOC-WORK-LIFECYCLE` | Replace lifecycle file editing/Git controls, ledger/task-fence/verdict display-derived decisions and **P3 heading-derived requirement declarations** with explicitly admitted structured facts in their respective existing owners. Retain narrative, complete independent semantic R3 coverage, lawful correction and human decisions. Adopt any necessary P3 source machine anchors together with P6 contracts; no dual authority or legacy fallback. |
| P3 installation | `GW-DOC-INSTALLATION-READINESS` §§3, 5–7, 9–10 | Replace repository rediscovery and document relocation under `GW-FR-082-REPOSITORY-AND-DOCUMENT-CONTINUITY` and `GW-FR-093-DOCUMENT-ROOT-MIGRATION-SAFETY` with the adopted cutover and [restore obligations](#backup-and-restore). Preserve unrelated account, configuration and repository safeguards. |
| P4 architecture | `GW-DOC-TECHNICAL-ARCHITECTURE`, `GW-DOC-WORKBENCH-COMPONENT-ARCHITECTURE`, `GW-DOC-OPENCODE-INTEGRATION-V1` and `GW-DOC-EXECUTION-CONTROL-PLANE` | Replace lifecycle filesystem custody and conversion with the SQLite boundary. Align observations, provider context, execution and recovery with that ownership. |
| P5 architecture decisions | `GW-DOC-TECHNICAL-DECISIONS` | Record the [affected decisions](#p5-decision-scope) under the adopted P4 boundaries. Preserve the original decisions and identify exactly which commitments their successors supersede. |
| P6 contracts | `GW-DOC-CANONICAL-CONTRACTS` §§4–19, 21, 25, 31–32, 34–35, 37–40 | Adopt content, storage, source-reclassification, exact P3 marker, transition-signing, manifest and task contracts. In §11.2 allow a **complete FINDINGS report without a repair**, but retain the existing **no per-finding correction records** and all whole-set consent/readback/reassessment guards. Replace §§5–6 reference commit/hash rules with [baseline verification and replay](#approval-identity-and-replay). |

Verify the resulting selected editions and dependent references together. If repository-native lifecycle storage or in-runtime predecessor access remains mandatory, return the conflicting decision to its owner and revise this design before planning execution.

### P5 decision scope

| Decision | Change required at adoption | Preserve |
|---|---|---|
| D2 | Read the signed task block from [PLAN](#plan) instead of extracting a Markdown fence. | One task grammar, deterministic materialization and review of the exact tasks. |
| D3 | Distinguish lifecycle revisions from external file snapshots. Supersede the exclusion of generated IDs from the [package hash](#approval-identity-and-replay) specifically for lifecycle revision IDs and their dependency targets. | Exclude dependency row IDs and external row IDs. Verify project bytes at the approved baseline and retain independent Order provenance. |
| D6, D11, D16 | Use CodeMirror through `MarkdownSourceEditor` for the complete document and existing Astryx controls for intake and explicit decisions under `GW-DOC-WORKBENCH-COMPONENT-ARCHITECTURE`. Supersede D11's textarea-only restriction for Markdown. The typed revision owns the content. | Dirty draft protection, explicit browser sign-off and daemon admission. No rich-text or rendered document authority. |
| D15, D18 | Retire the lifecycle documentation root, path-scoped Git saves, draft rediscovery and conversion in favor of [SQLite revision ownership](#sqlite-revision-ownership) and [clean cutover](#clean-cutover). | Repository access controls, provider isolation, single-writer custody and historical evidence. |
| D21 | Bind lifecycle proposals to immutable candidate revisions and exact bases or absence. Derive review comparisons from those values. | Keep file and Git diff rules for repository proposals. A displayed diff never authorizes a write. |

Retain D13 unchanged. P6 remains the single owner of schemas and contracts.

## Failure behavior

Before sign-off, a changed input reopens only the dependent decisions selected by the currentness owner. After sign-off, recheck the signed material set before effects. Material drift pauses work for governed handback and fresh approval. An unrelated commit alone does not move the baseline. Preserve cancellation, exhausted remediation and explicit blocks across restart.

On involuntary interruption, recover the existing intent, run or QA round from durable identities. Reconcile pending shared effects through their signed observer before any repeat. If the outcome is unknown, withhold the mutation. Continue eligible work automatically when transient prerequisites recover. A durable QA hold preserves successful members. Resume requires proof that the exact held prerequisite recovered and that the round, Approval and sequences still match.

Report the role, revision, field location, expected constraint and offending reference. A refusal at `R2 / requirements / RQ-01 / disposition / authorityRef` can explain that the selected key is unknown without guessing the intended replacement. Keep the draft accessible. Withhold advancement, writes and registration. A retry follows the stage's existing authorization.

**Document editing (SD11).** The pure lifecycle content owner derives the complete document from the pinned typed revision and maps edits back to that revision. Preserve exact prose for SOURCE, Research and Design. For an embedded outcome, bind its unique complete passage in the original request and require an unambiguous correspondence after editing. Keep separate outcome and supporting text distinct. For Requirements and Plan, use the existing typed member identities to retain decisions, dependencies, criterion proofs and coverage while updating statements, objectives and reasons. A moved section keeps its identity and links. Reject ambiguous correspondence or changes to generated terms without selecting a revision. No heading, example or position declares authority. Use the explicit linked requirement action for a deliberate change of application and the existing proposal path for other relationship changes. Derive Readiness, proposal and signed views from the corresponding immutable content. Never persist the display document.

**Workbench admission and feedback (SD11).** The daemon owns a reproducible action-specific eligibility/refusal observation over the exact proposal, Run, sequence, selected revision and current authority. The Workbench retains the last settled result for that identity while a poll is pending, including a first failed result with no prior success; on full reload it fetches the corresponding current observation before showing any actionable control. A superseded/late response cannot replace newer coherent evidence. Separate transport/connectivity failure from a deterministic refusal; neither blank pending state nor historical selection may erase the current blocker or enable submission. Only a newer settled observation, changed owning proposal/decision or revision legitimately supersedes that result. Keep unsaved Markdown locally through mode changes and conflicts; the daemon guards current identity at dispatch and transaction time. This is presentation of existing canonical facts, not a second persistent browser authority.

## Validation obligations

**SD13 — minimum sufficient executable proof.** The eight rows below define **seven bounded behavior proofs and one integrated journey**, not eight new suites or an exhaustive R01–R37 matrix. Each case uses actual current daemon/API/CLI/Workbench boundaries, literal expectations independent of the implementation rule, real SQLite/Git paths and only necessary external OpenCode stubs. Replace obsolete Markdown/file assertions within existing tests rather than preserve a legacy decoder or add duplicate scenarios. Two new focused test files cover missing SQLite lifecycle integrity and complete offline recovery; all other targets already exist. Keep each authorized test file within 150 lines, test within 25 lines and at most two small helpers under `GW-DOC-VALIDATION-STANDARD` §6.1. Test authorship and gate/manifest changes remain under existing `AGENTS.md` permissions; this design does not claim that any test has been edited, run or signed.

### Minimum necessary test design — inputs, public oracle and reuse

| Behavioral proof and implementation unit | Existing test to adapt / strictly necessary new target | Exact independent behavioral oracle |
|---|---|---|
| **SQLite WorkItem lifecycle** · I1–I3 | **New** `tests/sqlite-lifecycle.test.ts` | Through real create/Save/query and restarted SQLite daemon, each of Change/Defect/Investigation/Audit retains one WorkItem ID, kind, title, SOURCE and exact selected/historical role JSON; unsaved/proposed content is not accepted; Investigation/Audit terminal R1 has no delivery stages. No lifecycle file or clone-created queue. |
| **One-writer integrity and conflicts** · I2–I3 | **Same** `tests/sqlite-lifecycle.test.ts`; distinct assertions, not an extra suite | Two same-base Save commands race through the real guarded boundary: exactly one selected head changes; losing draft and previous content/edges remain intact. Foreign revision, late dependency mutation, invalid raw duplicate JSON member and corrupt/missing content refuse without partial mutation or fallback. A same-text revision after changed inputs carries different graph identity. |
| **P3/R2/PLAN admission** · I4 | **Adapt** `tests/r2-p3-structure.test.ts` and only its relevant `tests/readiness-registration.test.ts` case | Selected P3 marker and `[refs]` resolve one exact owner; injected narrative headings, paths or an invalid key do not. Read-only actionable recommendation and command both refuse the same unresolved/foreign disposition **with and without registration**. A missing/wrong-task R2→PLAN criterion binding refuses; a valid binding is admitted without invented authority or a duplicate task. |
| **Independent R3 and atomic repair** · I5 | **Adapt** `tests/stage-readiness-repair.test.ts` and `tests/stage-publication-recovery.test.ts` | Every required global/R2/TASK/direct-EDGE subject is reviewed; omit one and CLEAR is invalid. Complete nonrepairable FINDINGS stay visible with Accept findings unavailable. Lawful full-owner postimages select all revised heads and one consent receipt or none, including interrupted/retried settlement; one independent reassessment follows. Project manifest registration remains a separate guarded Git effect. |
| **Signed history and QA separation** · I6 | **Adapt** `tests/approval-signoff-result.test.ts`; reuse unaffected `tests/workflow-qa-proof-hold.test.ts` proof | One sign-off binds the selected SOURCE/PLAN/R3 graph, accepted task block and actual committed project/Order baseline. Replacing an upstream revision with the same text but different dependency identity invalidates current authority, not historical approval. Task reads reconstruct original signed definitions after a newer draft; independent candidate/QA evidence, no-op/mixed outcomes and terminal results remain governed by their existing checks. |
| **Workbench decisions and feedback** · I7 | **Adapt** `tests/workflow-r3-repair-review.test.ts`; reuse the focused refresh scenario in `tests/workflow-browser-journey.test.ts` | Real browser shows current/proposed/signed material and all findings without importing a predecessor converter. Guarded lifecycle Save has **no documentation Git effect**. Edit/Preview/Split preserves exact Markdown and local dirty text; failed/out-of-order polling retains the last settled blocker and cannot enable a refused action. |
| **Cutover and complete recovery** · I8 | **New** `tests/sqlite-recovery.test.ts` | Run the two actual offline CLI commands under stopped-writer custody. A consistent SQLite/WAL + evidence + required project/Order Git-object bundle restores to a new isolated root; exact approved history/task reads succeed independently of the original root. Remove one indispensable object and restore refuses without activating the target or changing originals. An old DB/clone cannot silently import predecessor WorkItems. |
| **Actual user journey** · I7 integration; independent I9 acceptance | **Adapt only** `tests/workflow-browser-journey.test.ts` case `WF-J01` | With scripted external OpenCode replies, create SOURCE → accept R1/R2/DESIGN/PLAN → independently review R3 → explicitly sign one current package → execute a signed task → prove V0–V7/QA → COMPLETE. Assert exact selected revision/receipt/Approval/terminal evidence through API and Workbench; remove the old WorkItem documentation-commit step. A green UI navigation sequence alone is not proof. |

**Fixture and gate disposition.** Keep the retired predecessor fixture, converter and `r3-conversion` gate absent. Preserve the independent current instruction refresh assertions and `r3-instruction-adoption` gate when redirecting the fixture to the current owner. In addition to current recovery proof, [I8.5](implementation-plan.md#i85--prove-the-cutover-through-i9) requires separate offline preview, apply, isolated readback, unsupported input, changed input, interruption and retry observations. Preserve independent QA, account and provider checks.

### Supporting behavior observations (reuse only where a selected test needs them)

The cases below are the existing **observation inventory**, not 34 individual implementation/test tasks. An implementer selects only those needed to make the eight specified proofs meaningful; unchanged behavior can retain existing independent evidence. R2 requirement coverage is checked against the exact accepted criterion, not by a test-count target.

| Case / independent observation | Expected result from existing canonical owners | R2 coverage |
|---|---|---|
| Create all four kinds and reopen after daemon restart | SOURCE and selected outputs round-trip through SQLite without lifecycle files. Terminal Research creates no downstream outputs. | R01–R05, R08, R17, R26, R30 |
| Save from two editors on the same base or submit another project's artifact ID | Only one competing save succeeds. Reject the foreign reference before returning content or changing a head. Preserve the losing draft. | R04–R05, R22, R31, R34, R36 |
| Attempt to overwrite, replace or delete a retained revision, append a dependency after insertion of its content, or corrupt its bytes | No supported write can alter history. Digest failure blocks use and cannot trigger fallback. | R04–R05, R10, R14, R23, R29 |
| Revalidate identical text after an upstream change | New revision and edges, equal content hash. The previous dependency graph and approval remain inspectable. | R10, R13–R14, R27, R29–R30 |
| Repeat the 20-owner incident with explanation, paths, pipes and example fences inside narrative | Exactly 20 intended keys resolve. A path appended to a key is refused at that field before recommendation, with and without registration. | R09, R25, R28 |
| Rename labels, translate the CLEAR message, then save a changed SOURCE | Rendering changes no digest. Selecting a new SOURCE triggers dependency and approval freshness checks. | R08–R11, R19, R27–R29 |
| Link only RQ-01 while the design discusses RQ-01 and RQ-02 and the task mentions RQ-01 and RQ-03 | Both omitted coverage rows fail independently. Shared wording grants no credit. | R09–R11, R25 |
| Supply a duplicate obligation, an empty delegated set, an unknown authority or a binding on the wrong task | Reject at the exact field. No prose explanation substitutes for a missing key. | R09–R11, R25 |
| Substitute a real but irrelevant proof or mark requested delivery document-only | Mechanical resolution alone makes no claim of adequacy. Independent review must challenge the mismatch. | R11, R16–R17, R25 |
| Omit a required global/R2/task/direct-edge subject, duplicate a check, or change a reviewed base | No CLEAR result. A complete zero-findings set may report CLEAR only with the independent PACKAGE assessment, including actual concurrency risks where relevant; it never grants human consent. | R10–R12, R17, R25 |
| Propose a DELTA on a stale P3 base and offer registration instead of an adopted amendment | Refuse the amendment and any reliance on the proposed bytes. Preserve the original authority and manifest. A LOCAL declaration stays private without explicit registration consent. | R09–R10, R25 |
| Combine a valid PLAN edit with an external-authority finding. Repeat with SOURCE and a human choice. | Retain complete FINDINGS. Refuse whole-set repair without moving any head or writing the manifest. No invented Return target. Evaluate Advance independently. | R11–R12, R17 |
| Review empty and mixed Plans | Empty review succeeds when otherwise valid. Delivery fails for zero tasks. Only signed tasks can execute. | R11, R15–R17, R25 |
| Give one task two acceptance references and supply evidence for the other one | The missing binding remains unproved. Shared legitimate targets reuse the same verified event. | R13, R16, R25 |
| Register a key, attempt sign-off against the old baseline, then select a commit containing the exact reviewed manifest and declaration | Refuse the old baseline. Matching committed material satisfies the repository check without changing any reviewed revision. | R09–R10, R13–R14, R25 |
| Sign, then change a material authority or only an unrelated file | Material drift prevents new effects. The unrelated edit leaves the approved baseline intact. | R13–R14, R25, R27, R29 |
| Offer two R2 revisions in one closure or replace a signed dependency with a different revision of equal digest | Reject conflicting roles before signing. Replay detects the changed identity even when content matches. | R04, R10, R13–R14, R29–R30 |
| Replace a failed candidate and present its predecessor's proof | Reject the old evidence. Verify the corrected member independently within signed scope. | R15–R16, R25 |
| Settle all-no-op, mixed and incomplete member sets | Only all-no-op terminates at V1. Mixed work retains no-op evidence in QA. An incomplete set cannot verify. | R15–R17 |
| Lose a shared operation result or restart during a held QA round | Observe before repeating a mutation. Resume only the exact restored hold. Repeated recovery cannot duplicate settlement. | R12, R15–R16, R23 |
| Inspect a completed criterion after later edits | Resolve the approved revisions and exact evidence. No inspection write, implicit patch merge or delivery. | R04, R13–R14, R16, R25, R32 |
| Retry after provider loss, return upstream, interrupt repair, then recover twice | No stale approval, inferred consent, duplicate writes or duplicate reassessment. The explicit decision and exact revision determine recovery. | R12, R15, R17, R23, R36 |
| Poll through refusal, pending refresh, connectivity loss and replacement | Stable relevant feedback and no stale enablement. | R12, R19, R37 |
| Keep the same key but change its selected source, supply an inconsistent catalog digest or point outside the edition | Reject the inconsistent selection before projection or cutover. Historical reads still use their own signed inputs. An absent retained source yields unavailable evidence. | R09–R10, R14, R25, R28 |
| Translate a feedback header or truncate a framed response | Recover the same verified event selection despite wording changes. Refuse the partial response. | R10, R15, R19, R28 |
| Correct R2 with unchanged DESIGN and PLAN text, then change one base after preview | Preview includes every dependent revalidation against the prospective graph. Stale consent moves no head. On fresh acceptance the original R3 still identifies the previous package. | R10–R12, R27, R29–R30 |
| Interrupt database-only repair before and after commit | Observe either the prior selections or the full new set with its receipt. Repeated recovery starts no duplicate assessment. | R05, R12, R22, R23 |
| Interrupt manifest registration after file write but before database settlement | Reconcile against the exact committed intent. Stop on foreign bytes. Never expose partial selection or repeat a completed effect. | R09, R12, R22, R25 |
| Read a signed task after a newer Plan draft exists and the checkout contains no lifecycle documents | Reconstruct from the approved SQLite PLAN. A missing approved revision fails closed even when a matching file exists. | R03–R05, R13–R14, R25, R30 |
| Open an unsupported database or clone a project with old WorkItem documents | Reject incompatible state without modification. Neither files nor exports create WorkItems or authorize work. | R01–R03, R23–R24 |
| Restore a consistent snapshot, then repeat with missing evidence or repository objects | Verify the original signed graph and task reconstruction on the complete restore. Block affected work on incomplete proof. | R13–R15, R23–R25 |
| Edit human SOURCE and other role narratives, change Edit/Preview/Split, then refresh during an external update | Exact authored text, source identity, preview and dirty buffer remain coherent. The conflicting Save is refused without hidden metadata recomposition or lost final-line access. | R07–R08, R18, R21–R22, R26, R31, R33–R35 |
| Attempt lifecycle-document Git commit, source Save during an active Run, and direct edit of signed/execution material | Lifecycle Save persists without a Git-document effect; active or signed writes refuse under the existing owner, while independent repository Git and proof remain available. | R20, R22, R31–R32, R36 |
| Archive/restore and change a WorkItem title, then restart the Workbench while an asynchronous Run settles | Identity, archive state, title and current phase attention converge without synthetic stage history or browser reload; history remains available. | R02, R06–R07, R17, R27, R35, R37 |
