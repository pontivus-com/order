<!-- Order template: change-r1-v2; authority: GW-DOC-WORK-LIFECYCLE-V1, GW-DOC-LIFECYCLE-CONTEXT-V2 -->

# Parallel implementation addendum — preparatory research

**Disposition:** pre-baseline investigation draft; not an admitted R1 result. The Work request controls entry. PR #92 remains open/draft at 9d017db1153f57acff73fc2f473ba2fc90413675; release target remains 7c686470756d35a52ea5f13ffaeaef872f63b231 as observed 2026-11-30. Neither is the required accepted successor. No executable probe or performance baseline has been obtained.

## Required change/current absence

The operator requires simultaneous plan-level and task-level concurrency, efficient plan decomposition and context, independent failure containment and complete UX. Existing serial behavior is evidence of a limitation, not a normative target.

## Evidence and findings

| ID | Observed evidence at UAT draft head (not successor) | Consequence |
|---|---|---|
| E01 | [Execution control plane §§2–4](https://github.com/pontivus-com/order/blob/9d017db1153f57acff73fc2f473ba2fc90413675/docs/architecture/execution-control-plane.md#L55-L139): one repository writer, global RUNNING exclusion, one task selected, non-overlapping periodic tick | P2/P3/P4 intent and scheduling laws must change, not merely thread count. |
| E02 | [Canonical contracts §7](https://github.com/pontivus-com/order/blob/9d017db1153f57acff73fc2f473ba2fc90413675/docs/contracts/canonical-contracts.md#L359-L370): dependencies eligibility-only; each run immutable approval baseline; no upstream bytes | Split ordered prerequisites from material dependencies; retain exact baseline identity and define verified input composition and integrated proof. |
| E03 | [execution.ts](https://github.com/pontivus-com/order/blob/9d017db1153f57acff73fc2f473ba2fc90413675/src/daemon/execution.ts#L1306-L1470): single-running assertion and global count checks in manual/QA/automatic admission; [sqlite.ts](https://github.com/pontivus-com/order/blob/9d017db1153f57acff73fc2f473ba2fc90413675/src/shell/sqlite.ts#L1851) count | Audit all start, continuation, QA, cancel, failure, aggregate, restart paths, not only global scheduler. |
| E04 | [authority.ts](https://github.com/pontivus-com/order/blob/9d017db1153f57acff73fc2f473ba2fc90413675/src/daemon/authority.ts#L1302-L1347): approvalContext constructs full closure material before task/role-specific projection | Separate integrity closure from minimal context. Inspect actual render, exact byte/source selection and provider instruction paths. UAT's source-aware custody is a dependency, not a replacement. |
| E05 | [Workbench §21.10](https://github.com/pontivus-com/order/blob/9d017db1153f57acff73fc2f473ba2fc90413675/docs/requirements/workbench.md#L1543-L1560), [WorkItemWorkspace](https://github.com/pontivus-com/order/blob/9d017db1153f57acff73fc2f473ba2fc90413675/ui/src/WorkItemWorkspace.tsx#L499-L517), [ExecutionWorkspace](https://github.com/pontivus-com/order/blob/9d017db1153f57acff73fc2f473ba2fc90413675/ui/src/ExecutionWorkspace.tsx#L280-L389): singular current owner, validation and manual actions | Derive multiple current task observations and exact action targets without persisted UI state; inspect queue, rail, context, acceptance and complete. |
| E06 | [Specification standard S8–S12](https://github.com/pontivus-com/order/blob/9d017db1153f57acff73fc2f473ba2fc90413675/docs/requirements/specification-standard.md#L130-L191): explicit dependencies and gates, no parallel/token optimization obligation | PLAN/R3, templates, parsers and signed package must support graph and context materiality; avoid excessive fragmentation. |
| E07 | [Canonical contracts](https://github.com/pontivus-com/order/blob/9d017db1153f57acff73fc2f473ba2fc90413675/docs/contracts/canonical-contracts.md#L999-L1025): canonical task derived from signed plan + mutable row, continuation singular | Preserve derivation; version semantics and migration only where necessary. |
| E08 | [Current UAT package](https://github.com/pontivus-com/order/blob/9d017db1153f57acff73fc2f473ba2fc90413675/docs/order/work-items/work_0f6d97bf-5c9e-4ed7-8f4c-2dd8806d4a21/uat-remediation-specification.md) T04/05/07/08/09/10/11 | Reuse actual installed certification, exact source-aware custody, gate runner, provider admission and canonical reconciliation after independent closure. Do not modify that package. |

## Governing authority and investigation boundaries

Resolve current manifest and all applicable P1–P6 refs specified in Work request after predecessor acceptance. Confirm exact commit, tree, installation SOURCE_COMMIT, accepted QA evidence, PR ancestry and canonical current/retained owner pins. Record actual owner/consumer inventory including lifecycle/specification templates and stage prompts; Approval construction/currentness and signed task parsing; core eligibility/aggregation/attention; coordinator scheduling and async wake; SQLite schema/transactions/migration; repository workspace/patch/candidate copy and gate environment; OpenCode admission/control/session account readiness; HTTP/CLI/settings, browser query keys and invalidation; Workbench screens and reference atlas; installation packaging/catalog and CI/release/retry. Inspect all references to currentExecutionOwner, global count/unique active Run, dependency, candidate identity, validation boundary and workItem.status across production and test files. Search by both symbol and semantic claim; record exact producer → carrier → consumer → effect/observation, owner, evidence and disposition for each. Cross-check documentation, tests, actual effects and current provider protocol; source path presence alone does not prove behavior.

## Unresolved facts

- Exact accepted predecessor and any new UAT changes; current schema versions, active/retained approval and Run shapes, package and catalog admission.
- Actual pinned OpenCode support for isolated simultaneous sessions/processes/accounts; concurrent workspace and model request correlation, cancellation isolation, account/credential/control readiness and provider limit behavior. Use controlled independent sessions, not a claim based on API names.
- Git patch composition, path and semantic conflict detection, base/result tree identity, rename/delete/mode/symlink/untracked behavior; clean isolation and independent gate effects; migration and restart replay. Prove feasibility with scratch repos on accepted baseline.
- Exact S8 task block schema and how legacy approvals remain serial/eligibility-only; whether current runtime can reconstruct the added work without self-bootstrap.
- Representative serial baseline and provider token accounting: actual prompt bytes/tokens including tools, cached/uncached accounting, role/retries, model and workload pinning, gate timing, capacity, failure and cost. No numerical savings asserted.
- Pinned Astryx feasibility and actual rendered current reference states; explicit UX design disposition and final measurement thresholds.

## Verdict

Preliminary findings justify the requested scope; R1 admission is blocked on the exact verified post-UAT successor and unresolved facts above. Requirements, solution design and implementation plan in this directory are substantive preparatory drafts to reduce later work, not stage promotions or authorization. Reassess all evidence and affected artifacts before sign-off.
