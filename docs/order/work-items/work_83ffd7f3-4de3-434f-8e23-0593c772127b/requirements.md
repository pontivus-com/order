<!-- Order template: change-r2-v2; authority: GW-DOC-WORK-LIFECYCLE-V1, GW-DOC-LIFECYCLE-CONTEXT-V2, GW-DOC-SPECIFICATION-STANDARD-V2, GW-FR-096-LIFECYCLE-AUTHORITY-DISPOSITION, GW-DOC-WORK-ITEM-DOCUMENT-SYSTEM, GW-DOC-WORK-LIFECYCLE, GW-DOC-LIFECYCLE-CONTEXT, GW-DOC-SPECIFICATION-STANDARD, GW-DOC-MARKDOWN-WORKBENCH, GW-DOC-WORKBENCH-UX, GW-DOC-INSTALLATION-READINESS -->
# Lifecycle authority and recovery

## P2 intent and R1 factual basis

The [Work request](work-request.md#requested-outcome) explicitly seeks installation-local SQLite authority for WorkItem identity, originating intent and immutable lifecycle revisions, while retaining Git authority over code, project manifests and permanent project governance. This is the supplied product constraint, **not** an adopted technical design. A repository clone alone must not recreate an installation's queue or execution history; verified recovery and separate preservation of predecessor evidence are required.

The [R1 investigation](research.md#affected-producerconsumer-path) and [baseline](research/code-complexity-baseline.md#architectural-responsibilities-and-supporting-measurements) trace all 20 materially affected consumer paths. They identify layout-dependent workflow decisions, unequal R2 recommendation/admission checks, unstable refusal visibility, repeated execution-origin selection and mixed source/authority ownership. They also identify legitimate canonical sharing, distinct Git/installer consumers, human consent and independent QA. The evidence supports bounded requirements, not wholesale code replacement.

R01–R24 remain the original requested outcomes. R25–R37 account for **13 materially affected, already-binding P3 owners** cited in R1 but omitted from the prior ledger. These are preservation/authority-coverage obligations, not new features. DELTA signals a proposed change to the existing concern; REFERENCE keeps its outcome unchanged. Neither changes permanent authority or advances the WorkItem.

## Functional authority disposition ledger

| Requirement | Disposition | Canonical owner |
|---|---|---|
| R01 Store identity and originating intent in SQLite | DELTA | GW-FR-009-PORTABLE-WORK-ITEM-SOURCE |
| R02 List the project queue from durable selections | DELTA | GW-FR-013-PORTABLE-QUEUE-RECONCILIATION |
| R03 Store lifecycle content outside the repository | DELTA | GW-FR-060-PROJECT-LOCAL-WORKITEM-DOCUMENTATION |
| R04 Address saved documents by role and revision | DELTA | GW-FR-061-DETERMINISTIC-WORKITEM-DOCUMENT-LAYOUT |
| R05 Reopen saved drafts without inferring acceptance | DELTA | GW-FR-070-REPOSITORY-LIFECYCLE-DRAFT-REDISCOVERY |
| R06 Archive and restore through the WorkItem flag | DELTA | GW-FR-078-PORTABLE-WORKITEM-ARCHIVE |
| R07 Revise the title through SOURCE | DELTA | GW-FR-077-DIRECT-WORKITEM-TITLE-EDIT |
| R08 Select versioned content by kind and role | DELTA | GW-FR-011-VERSIONED-AUTHORING-SCHEMAS |
| R09 Resolve structured requirement dispositions before recommendation and acceptance | DELTA | GW-FR-096-LIFECYCLE-AUTHORITY-DISPOSITION |
| R10 Bind conformance to immutable inputs | DELTA | GW-FR-097-STAGE-CONFORMANCE-OUTPUT-CLOSURE |
| R11 Account for the full package and every finding | REFERENCE | GW-FR-098-READINESS-AUTHORITY-TOPOLOGY-REVIEW |
| R12 Bind proposals and repair consent to revisions | DELTA | GW-FR-207-PROPOSAL-AUTHORITY-BOUNDARY |
| R13 Bind SOURCE and exact reviewed material at signing | DELTA | GW-FR-017-SOURCE-SIGNOFF-BINDING |
| R14 Check currentness against selected revisions and committed project inputs without mutating evidence | DELTA | GW-FR-212-APPROVAL-PURITY-AND-CURRENTNESS |
| R15 Preserve bounded execution and recovery | REFERENCE | GW-FR-003-DURABLE-BOUNDED-EXECUTION |
| R16 Preserve independent validation and QA | REFERENCE | GW-FR-004-INDEPENDENT-VALIDATION |
| R17 Preserve human transitions and non-delivery outcomes | REFERENCE | GW-FR-001-GOVERNED-LIFECYCLE |
| R18 Edit one complete document with exact Markdown and retained decisions | DELTA | GW-FR-065-EXACT-SOURCE-MARKDOWN-EDITOR |
| R19 Keep refusal feedback visible during refresh | REFERENCE | GW-FR-226-WORKFLOW-CRITICAL-FEEDBACK |
| R20 Replace documentation commits with guarded saves | DELTA | GW-FR-062-EXPLICIT-DOCUMENTATION-GIT-SAVE |
| R21 Replace lifecycle Git status with revision comparisons | DELTA | GW-FR-063-DOCUMENTATION-GIT-STATUS |
| R22 Guard writes by selected revision and custody | DELTA | GW-FR-071-DOCUMENTATION-GIT-ELIGIBILITY |
| R23 Recover from consistent backups and explicitly migrate proved WorkItems offline while preserving originals | DELTA | GW-FR-082-REPOSITORY-AND-DOCUMENT-CONTINUITY |
| R24 Retire lifecycle root configuration, installer conversion and runtime migration | DELTA | GW-FR-093-DOCUMENT-ROOT-MIGRATION-SAFETY |
| R25 Preserve exact reproducible authority | REFERENCE | GW-FR-002-REPRODUCIBLE-AUTHORITY |
| R26 Preserve controlled intake selections | REFERENCE | GW-FR-012-CATALOG-DRIVEN-AUTHORING |
| R27 Preserve originating-intent freshness | DELTA | GW-FR-014-SOURCE-FRESHNESS |
| R28 Preserve required stage source context | DELTA | GW-FR-015-SOURCE-CONTEXT-PROJECTION |
| R29 Preserve source conformance identity | DELTA | GW-FR-016-SOURCE-CONFORMANCE-IDENTITY |
| R30 Preserve one source for all consumers | DELTA | GW-FR-018-SOURCE-CONSUMER-CLOSURE |
| R31 Preserve governed authoring mutations | DELTA | GW-FR-022-GOVERNED-MARKDOWN-EDITING |
| R32 Preserve read-only signed/execution material | REFERENCE | GW-FR-027-READONLY-EXECUTION-EDITOR-BOUNDARY |
| R33 Preserve Edit/Preview/Split behavior | REFERENCE | GW-FR-066-DOCUMENT-EDIT-PREVIEW-MODES |
| R34 Preserve dirty/conflict continuity | REFERENCE | GW-FR-069-EDITOR-STATE-CONTINUITY |
| R35 Preserve human-first source editing | DELTA | GW-FR-089-HUMAN-FIRST-WORKITEM-SOURCE-EDITOR |
| R36 Preserve active-Run mutation protection | REFERENCE | GW-FR-208-ACTIVE-RUN-AUTHORITY-EXCLUSION |
| R37 Preserve asynchronous workflow convergence | REFERENCE | GW-FR-210-ASYNC-WORKFLOW-CONVERGENCE |

## Required observable outcome/delta

An operator can create, discover, edit, review, return to and recover a WorkItem through one selected lifecycle history. Saved content remains inspectable after later drafts, failures and restarts. A saved revision, proposed revision, human decision and signed package have distinguishable meaning. Presentation-only changes to headings, UI copy or prompt text must not change deterministic eligibility. The last settled refusal and its owning recovery must remain visible through refresh and polling.

The requested SQLite ownership replaces lifecycle-document Git and clone-based discovery **only if the necessary authority changes are adopted**. Git continues to govern repository code, project authority, candidate protection and signed Git material. Recovery requires verified state and evidence, not mere repository configuration.

### Preservation before simplification

The single acceptance matrix below reconciles R01–R37 with the [20 R1 consumer paths](research.md#affected-producerconsumer-path). R01–R24 define the proposed outcomes; R25–R37 preserve otherwise omitted, already-binding concerns. The matrix records observable behavior, protected independent consumers and negative results, **not** implementation tasks.

Across every change, preserve all four governed work kinds, currentness and human-owned phase decisions, Returns, R3 independent assessment, exact sign-off, bounded execution, independent verification/QA, terminal Investigation/Audit, exact human narrative, dirty-buffer safety, distinct project/candidate Git effects, provider isolation and interruption/recovery. A smaller implementation may remove a mechanism only after DESIGN identifies the final independent consumer and proves these outcomes remain possible.

## Acceptance criteria

Acceptance is assessed at the relevant public workflow boundary against the exact selected material; these criteria do not authorize new tests in R2. R1 provides source locations for the affected producers and consumers.

| ID | Required observable result | Preservation and negative behavior |
|---|---|---|
| R01 | Reopen the same ID, kind, request and title after restart/verified restore. | A clone cannot fabricate the queue; source identity is not inferred from paths. |
| R02 | List one current selection and archive state per WorkItem. | Source/queue readers cannot create duplicate IDs or past human decisions. |
| R03 | Recover exact saved R1/R2/DESIGN/PLAN/R3 content without lifecycle files. | Project/code Git material and exact human narrative remain independently intact. |
| R04 | Inspect a historical, proposed or selected document by WorkItem, role and revision. | Reject foreign/ambiguous identity; no silent newer-revision substitution. |
| R05 | Reopen drafts after restart separately from accepted output. | Existence, edit time or replay never confers acceptance. |
| R06 | Archive/restore queue visibility while retaining identity and history. | Archive neither deletes material nor creates another terminal state. |
| R07 | One canonical title edit survives reload. | No independently writable title copy or stale overwrite. |
| R08 | Kind and pinned version select one authoring/document route; while the WorkItem remains an unprogressed IDEA with no STAGE Run, allow an explicitly guarded correction of `schemaId` or `projectId` against the uniquely selected Project and any immutable remediation parent. | Preserve four kinds, fixed WorkItem ID/derived origin and controlled catalogs. Historical SOURCE revisions retain original Project attribution and access checks. After progression or a STAGE Run, refuse reclassification without changing history; never create another project/queue identity. |
| R09 | An action recommended as eligible admits the exact resolved requirement owners, or visibly states its blocker. | Registration remains separately authorized; advisory text cannot grant consent; commands recheck. |
| R10 | Changes in material or authority invalidate dependent currentness. | Do not decide from heading/format or retain obsolete acceptance. |
| R11 | Readiness covers the complete material package and current findings. | CLEAR cannot depend on English display copy; reviewer judgment stays independent. |
| R12 | Repair consent binds the exact displayed revision/findings and settles once. | Partial, stale and superseded consent perform no effect; Return remains human-owned. |
| R13 | Sign-off binds exact originating request, PLAN, R3, authority and Git baseline. | Identical content on different material dependencies cannot inherit approval. |
| R14 | Currentness checks and historical inspection remain distinct and non-mutating. | Later edits cannot rewrite signed history or authorize stale work. |
| R15 | Approved task/Run progress recovers after interruption within bounded retry rules. | Provider session or abandoned checkout never becomes task authority. |
| R16 | Candidate completion requires actual current deterministic and independent proof. | No skipped gates, builder self-approval or QA compensation. |
| R17 | Only human commands advance/Return/sign; Investigation/Audit can end without PLAN. | Preserve no-op, mixed, failed, blocked and successful outcomes distinctly. |
| R18 | One complete document exposes the authored text and decisions even when narrative is absent. A prose edit preserves unrelated text, identities and relationships. | No field picker, raw schema controls, alternate rich-text authority, arbitrary code editor or implicit submission. An ambiguous edit preserves the draft and leaves the selected revision unchanged. |
| R19 | Last settled refusal remains visible until a newer authoritative observation supersedes it. | Polling, placeholders and historical navigation cannot clear errors or grant permission. |
| R20 | A guarded lifecycle save persists content without document Git commits. | No automatic staging, code commit, project authority write or unrelated Git effect. |
| R21 | Show dirty, persisted, proposed and signed status distinctly. | A saved draft must not be presented as accepted, committed or backed up. |
| R22 | Concurrent/stale saves yield one guarded winner and explicit recoverable conflict. | No hidden merge or unauthorized alternate writer. |
| R23 | Verified restore recovers exact current revisions and evidence. The standalone offline tool accounts for each predecessor WorkItem and publishes only a verified inactive backup for separate restore. | Unsupported, missing or ambiguous material blocks publication. Originals stay intact. No transferred signature, duplicate effect or implied completion. |
| R24 | Current-only installation retains valid settings and Project grants. No installed lifecycle root option, converter or predecessor takeover exists. | Refuse unsupported formats unchanged. Preserve independent repository, candidate, account/configuration and installer safeguards. |
| R25 | Reconstruct each signed task from exact selected governing and verification authority. | No guessed editions, parallel registry or uncommitted material authority. |
| R26 | Creation selects kind, project and concerns, deriving system metadata. | No user-entered process keys, paths or invented work kinds. |
| R27 | An intent change invalidates affected downstream stage and sign-off currentness. | Source revision identity cannot be ignored after outputs exist. |
| R28 | Each stage receives the current intended request and applicable resolved authority. | Prompt summaries and source language cannot replace governed stage inputs. |
| R29 | Changing the selected source invalidates dependent conformance even if displayed title is unchanged. | No projection-only equality that preserves stale evidence. |
| R30 | Queue, prompt, review, sign-off and execution consume one reconciled source selection. | No independent source lookup/selection authority in another layer. |
| R31 | Permitted edits save only governed current material with exact conflict response. | R3, signed material, production code and unrelated authority are not directly editable. |
| R32 | Signed documents and execution evidence remain inspectable, not mutable by the editor. | No candidate code/test/configuration or approval-state editor after sign-off. |
| R33 | Edit/Preview/Split share the current buffer and keep the selected document. | A mode change never saves or normalizes source. |
| R34 | Refresh and external changes retain dirty state and disclose conflicts. | No silent reset, rebasing or loss of final source lines/controls. |
| R35 | Normal source editing emphasizes the human request and hides technical metadata from ordinary editing. | Preserve exact technical inspection and one canonical identity. |
| R36 | Active provider work and durable effects exclude ordinary competing Save. | Preserve the exact authorized settled-stage Save exception only. |
| R37 | Asynchronous completion, Return and failure become visible without page reload. | Terminal event history and the current blocker remain inspectable. |

## Scope/exclusions

This requirements analysis defines observable outcomes. The sole offline transfer exception follows `GW-DOC-INSTALLATION-READINESS` §6. It confers no runtime import, dual-write, deployment or test-edit authorization. R25–R37 retain their permanent P3 keys.

## Failure/negative behavior

Invalid, missing, foreign or ambiguous source/role/revision/project/authority/task/evidence fails at its owning boundary with an explicit actionable reason and no unauthorized side effect. Stale writes keep the current selection and the operator's draft. Unsettled effects and provider work cannot be accepted through another interface. Preserve valid independent judgments and protected history rather than rewriting them to match a later failure.

## Material compatibility/security/performance constraints

Keep project isolation, installation-local custody, exclusive daemon writers, exact identity/digest verification, guarded transactions, provider/session containment, account/settings continuity, repository source identity and independent candidate/QA protection. Browser and provider cannot write SQLite. No storage transaction spans provider, Git or filesystem effects. A restore must prove the selected state, evidence and required Git objects together. Original predecessor evidence is retained outside the new productive runtime.

## Open product/authority questions

The Work request supplies the intended installation-local authority, clone-independent queue, clean cutover and separately retained predecessor evidence. R2 does not invent an alternative product objective or imply that clean start is already legal under current permanent P3. **Formal P2–P6 adoption remains outstanding:** [the governing sequence](solution-design.md#decisions-required-before-implementation) identifies conflicting portable-source, document-Git, rediscovery, editor and installation continuity owners. Ordinary P3 declaration semantics and contradictory editor guidance remain decisions for their permanent owners, not implementation workers.

**R2 assessment:** the original 24 outcome rows are preserved, 13 previously omitted P3 obligations are dispositioned, and observable behavior, failure and preservation are traceable for all 37 entries. This is an R2 analysis for human review, **not** a persisted lifecycle transition, permanent requirements adoption, signed package or implementation authorization.
