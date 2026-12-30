<!-- Order template: change-r1-v2; authority: GW-DOC-WORK-LIFECYCLE-V1, GW-DOC-LIFECYCLE-CONTEXT-V2, GW-DOC-WORK-LIFECYCLE, GW-DOC-LIFECYCLE-CONTEXT, GW-DOC-TECHNICAL-ARCHITECTURE, GW-DOC-CANONICAL-CONTRACTS, GW-DOC-WORKBENCH-COMPONENT-ARCHITECTURE -->
# Why lifecycle decisions depend on document formatting

## Current state/absence

At `9a5beddca286372eee04537263ef61ace634e110` the daemon persists decisions and artifact references in SQLite while lifecycle source and output content reside in repository files. The [request](work-request.md) moves that content into the same transaction boundary as selection and consent.

## Evidence

The [incident record](../work_1a2720fa-709f-4a9b-8ed3-84e0b7007cdb/research.md#two-failures-on-one-unchanged-requirements-proposal) reports a recommendation without registration followed by rejection of the same proposal. The first explanatory line was parsed as a table header. Each of the 20 owner cells also combined a valid key with a path. Relaxing just the delimiter check would leave every key unresolved.

The same record distinguishes source inspection of the flashing warning from a reproduced browser trace. The first failed observation has no previous success. Clearing the query error during refetch temporarily removes the only visible refusal. An obsolete response and an in-flight refresh require different handling.

## Governing authority

The current P3 source rules require repository rediscovery. P4 requires a standalone converter and P5 excludes generated IDs from package identity. P6 requires committed project references. The [adoption table](solution-design.md#decisions-required-before-implementation) identifies where those obligations change. The existing workbench component owner already assigns exact Markdown editing to CodeMirror and ordinary fields to Astryx.

## Affected producer→consumer path

| Evidence at the pinned revision | Consequence |
|---|---|
| `src/daemon/proposal-publication.ts:249–266`, `src/daemon/stage-settlement.ts:210–263`, `src/core/work-item-source.ts:620–657` | Registration conditionally gates validation during recommendation. Publication parses layout again. Both boundaries need the same material check. |
| `ui/src/useWorkItemObservation.ts:18–48`, `ui/src/ActivityWorkspace.tsx:507–513` | Query transport state currently controls the lifetime of refusal feedback. |
| `src/core/execution.ts:627–688`, `src/daemon/authority.ts:1138–1184`, `src/daemon/approval-authority.ts:1057–1217` | Task extraction, unchanged dependent revalidation and signed reads consume file-backed material. Replacing only intake leaves these paths intact. |
| `src/shell/sqlite.ts:82–148`, `src/installer.ts:472–517,1333` | Existing artifact edges and approval roots can be reused. The installation path explicitly loads conversion tools. |
| `scripts/build-application.ts:16–17`, `scripts/package-release.ts:72–90`, `scripts/verify-release.ts:73–94`, `tsconfig.json:23–30` | Build and release checks require the converters. Type checking includes tests that import them. The [plan](implementation-plan.md#expected-production-and-testvalidation-surface) assigns these consumers together. |

## Downstream invariants

Keep exact authority matching, role-specific outcomes, explicit consent, frozen dependencies, independent verification and read-only inspection. Preserve historic evidence. A display change cannot alter a decision or a digest.

## Unresolved facts

The [three earlier questions](../work_1a2720fa-709f-4a9b-8ed3-84e0b7007cdb/research.md#unresolved-questions) have dispositions for this change. Standalone lifecycle Markdown editing ends. Reviewed JSON and selected external material supply identity under [Approval](solution-design.md#approval-identity-and-replay). Renderings are disposable. Upstream stages gain no automatic correction permission. Invalid R2 input returns a field diagnostic. Only the existing authorized R3 correction path and its existing limits apply. No additional factual investigation is assigned to implementation.

## Verdict

The evidence supports the [requirements](requirements.md). The original incident remains historical evidence. Future behavioral proof belongs to the planned candidate.
