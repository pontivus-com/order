<!-- Order template: change-r2-v2; authority: GW-DOC-WORK-LIFECYCLE-V1, GW-DOC-LIFECYCLE-CONTEXT-V2, GW-DOC-SPECIFICATION-STANDARD-V2, GW-FR-096-LIFECYCLE-AUTHORITY-DISPOSITION, GW-DOC-WORK-ITEM-DOCUMENT-SYSTEM, GW-DOC-WORK-LIFECYCLE, GW-DOC-LIFECYCLE-CONTEXT, GW-DOC-SPECIFICATION-STANDARD, GW-DOC-MARKDOWN-WORKBENCH, GW-DOC-WORKBENCH-UX, GW-DOC-INSTALLATION-READINESS -->
# Lifecycle authority and recovery

## P2 intent and R1 factual basis

The [request](work-request.md) requires a deterministic record for each stage. [Research](research.md) shows how layout, conditional validation and temporary query state affect decisions today. These are proposed changes to existing owners. The ledger uses the currently admitted format until its successor is adopted.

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
| R18 Edit structured fields and exact Markdown narrative | DELTA | GW-FR-065-EXACT-SOURCE-MARKDOWN-EDITOR |
| R19 Keep refusal feedback visible during refresh | REFERENCE | GW-FR-226-WORKFLOW-CRITICAL-FEEDBACK |
| R20 Replace documentation commits with guarded saves | DELTA | GW-FR-062-EXPLICIT-DOCUMENTATION-GIT-SAVE |
| R21 Replace lifecycle Git status with revision comparisons | DELTA | GW-FR-063-DOCUMENTATION-GIT-STATUS |
| R22 Guard writes by selected revision and custody | DELTA | GW-FR-071-DOCUMENTATION-GIT-ELIGIBILITY |
| R23 Recover from consistent backups and preserve predecessor evidence separately | DELTA | GW-FR-082-REPOSITORY-AND-DOCUMENT-CONTINUITY |
| R24 Retire lifecycle root configuration and migration | DELTA | GW-FR-093-DOCUMENT-ROOT-MIGRATION-SAFETY |

## Required observable outcome/delta

Each saved revision is immutable. The workbench displays the exact selected material and the action's settled eligibility. A reviewer can trace a completed obligation back to the signed task, accepted inputs and governing edition after later edits. An installation with only a repository clone has no reconstructed queue or execution history.

### Preservation before simplification

Check each ledger entry against the reviewed [AS IS paths](research.md#affected-producerconsumer-path). Identify the required observable change, existing behavior that must survive, affected callers and the failure or no-effect result. Keep a reference to the governing owner and the evidence for each. Return factual gaps to R1 and product choices to the originating authority before [comparing designs](solution-design/minimum-necessary-architecture.md).

In particular, distinguish document staging from repository identity repair, lifecycle editing from narrative rendering, review proposals from authority registration, and current eligibility from historical inspection. Preserve cancellation, recovery, independent verification and human consent even when the underlying representation changes. A projected saving cannot relax an acceptance criterion.

## Acceptance criteria

| IDs | Observable result |
|---|---|
| R01–R08 | Reopen all four kinds after restart. Preserve identity, drafts, title and archive state. Concurrent saves admit one winner. No lifecycle path participates in a read or write. |
| R09–R12 | Formatting changes preserve the 20 selected keys. An unknown key prevents a recommendation. Missing subjects prevent clearance. A complete nonrepairable finding remains visible. Stale or partial consent selects nothing. Recovery consumes a committed repair once. |
| R13–R17 | Sign only exact reviewed material proved at the selected baseline. A substituted revision fails even with identical text. Replay uses the signed graph. No-op, mixed, failed and incomplete candidates retain distinct outcomes. Investigation and Audit end without delivery. |
| R18–R22 | Preserve dirty edits and literal narrative. A failed initial poll followed by refresh never removes the settled refusal or grants permission. A different action cannot override it. An editor changes the selection only through a successful guarded save. |
| R23–R24 | Fresh activation leaves predecessor stores untouched. Restore verified state with matching evidence and repository objects. Incomplete proof blocks affected work. Neither installed tools nor release media include the retired document converter. |

## Scope/exclusions

The [plan](implementation-plan.md) describes future delivery. This package requests documentation only. No runtime conversion, import, dual write, background commit, expanded correction entitlement, automatic acceptance, merge or deployment. No registration request is needed for these existing owners.

## Failure/negative behavior

Refuse ambiguous content, foreign identities, stale bases and wrong editions at their owning boundary. Keep the prior selection and user draft. An incomplete external effect stays pending until its exact outcome is proved. A changed authority cannot be accepted through narrative or registration alone.

## Material compatibility/security/performance constraints

Keep project isolation, single-writer custody, existing account and configuration safeguards and provider containment. No database access from browser or provider. Exclude provider, Git and filesystem operations from database transactions. History outside this installation remains preserved in its original state and cannot authorize work here.

## Open product/authority questions

The proposed policy is a clean start with predecessor evidence retained outside the runtime. There is no implementation choice between migration and clean start. [Adoption](solution-design.md#decisions-required-before-implementation) and human acceptance remain outstanding. The ledger grants neither.
