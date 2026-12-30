<!-- Order template: change-r1-v2; authority: GW-DOC-WORK-LIFECYCLE-V1, GW-DOC-LIFECYCLE-CONTEXT-V2, GW-DOC-WORK-LIFECYCLE, GW-DOC-LIFECYCLE-CONTEXT, GW-DOC-TECHNICAL-ARCHITECTURE, GW-DOC-CANONICAL-CONTRACTS, GW-DOC-WORKBENCH-COMPONENT-ARCHITECTURE -->
# AS IS architecture and lifecycle decision paths

## Current state/absence

At `9a5beddca286372eee04537263ef61ace634e110` the daemon persists decisions and artifact references in SQLite while lifecycle source and output content reside in repository files. The [request](work-request.md) describes the proposed change. The [code and complexity baseline](research/code-complexity-baseline.md) records the wider measurement scope separately from this incident.

## Evidence

The [incident record](../work_1a2720fa-709f-4a9b-8ed3-84e0b7007cdb/research.md#two-failures-on-one-unchanged-requirements-proposal) reports a recommendation without registration followed by rejection of the same proposal. The first explanatory line was parsed as a table header. Each of the 20 owner cells also combined a valid key with a path. Relaxing just the delimiter check would leave every key unresolved.

The same record distinguishes source inspection of the flashing warning from a reproduced browser trace. The first failed observation has no previous success. Clearing the query error during refetch temporarily removes the only visible refusal. An obsolete response and an in-flight refresh require different handling.

## Governing authority

The current P3 source rules require repository rediscovery. P4 requires a standalone converter and P5 excludes generated IDs from package identity. P6 requires committed project references. The [adoption table](solution-design.md#decisions-required-before-implementation) identifies where those obligations change. The existing workbench component owner already assigns exact Markdown editing to CodeMirror and ordinary fields to Astryx.

## Affected producer→consumer path

Trace each material fact from its producer and representation through storage, readers, decision sites and the writer or terminal effect. Include failure, interruption and no-effect paths. Identify consumers outside the original forecast, including callers that share a capability for unrelated reasons. Distinguish observed behavior, source-derived conclusions and unverified claims. Reconcile evidence from different revisions before combining it.

| Evidence at the incident revision | Current behavior |
|---|---|
| `src/daemon/proposal-publication.ts:249–266`, `src/daemon/stage-settlement.ts:210–263`, `src/core/work-item-source.ts:620–657` | Registration conditionally gates validation during recommendation. Publication parses layout again. |
| `ui/src/useWorkItemObservation.ts:18–48`, `ui/src/ActivityWorkspace.tsx:507–513` | Query transport state currently controls the lifetime of refusal feedback. |
| `src/core/execution.ts:627–688`, `src/daemon/authority.ts:1138–1184`, `src/daemon/approval-authority.ts:1057–1217` | Task extraction, unchanged dependent revalidation and signed reads consume file-backed material. Replacing only intake leaves these paths intact. |
| `src/shell/sqlite.ts:82–148`, `src/installer.ts:472–517,1333` | SQLite stores artifact edges and approval roots. The installation path explicitly loads conversion tools. |
| `scripts/build-application.ts:16–17`, `scripts/package-release.ts:72–90`, `scripts/verify-release.ts:73–94`, `tsconfig.json:23–30` | Build and release checks require the converters. Type checking includes tests that import them. The [plan](implementation-plan.md#expected-production-and-testvalidation-surface) assigns these consumers together. |

## Downstream invariants

Keep exact authority matching, role-specific outcomes, explicit consent, frozen dependencies, independent verification and read-only inspection. Preserve historic evidence. A display change cannot alter a decision or a digest.

## Unresolved facts

The [three earlier questions](../work_1a2720fa-709f-4a9b-8ed3-84e0b7007cdb/research.md#unresolved-questions) have proposed dispositions in [DESIGN](solution-design.md#solution-design-meta-plan). The wider AS IS analysis remains open. Reconcile the incident and consumer inventories against the selected source and authority editions. Cover intake through all terminal routes, Return, repair, restart, historical inspection, provider resources, browser observations, setup, packaging, recovery and shared verification fixtures. Record justified exclusions and evidence limits. Resolve any missing consumer or contradiction that could change scope, ownership or preservation here before handing off.

## Verdict

The incident evidence supports the reported failure mechanisms. The initial size measurements alone cannot establish which code is unnecessary. Submit the complete factual scope, evidence, uncertainties and baseline for human review under `GW-DOC-LIFECYCLE-CONTEXT` §6 before [R2 confirms the required outcomes](requirements.md#required-observable-outcomedelta). No implementation task owns unresolved research.
