# AS IS code and complexity baseline

[R1 evidence](../research.md#affected-producerconsumer-path) · [Sequence](../solution-design.md#solution-design-meta-plan)

## Measured scope

At `d75a1f5b4c02660182731883edb3024f1bcab05a`, the tracked TypeScript inventory gives the following starting measurements. The counts include unaffected code. They establish a denominator for detecting movement across boundaries. They cannot predict savings.

| Tracked .ts and .tsx files | Files | Physical lines |
|---|---:|---:|
| Backend and installer under `src/` | 80 | 55,669 |
| Workbench under `ui/src/` | 81 | 25,891 |
| Build and distribution under `scripts/` | 7 | 1,943 |
| Combined production and tooling | 168 | 83,503 |
| Tests and fixtures under `tests/`, reported separately | 59 | 5,689 |

Enumerate the tracked paths at the pinned revision with `git ls-tree -r --name-only`. Count physical lines in each Git blob using byte-string `splitlines()`, including blank lines and comments. Exclude generated and vendored output. Report changes in resources, schemas outside TypeScript, configuration, styles and documentation separately. Identify any code moved outside these roots. Also measure the affected responsibilities alone, counting shared code once in totals.

## Evidence to collect per responsibility

| Observation | Counting method and evidence |
|---|---|
| Size and complexity | Record the functions and modules, physical lines, branch points and maximum decision nesting. Name the analysis tool, version and counting conventions. Compare the same functions or their named successors, including helpers extracted from them. |
| Decision ownership | List independent implementations of each rule with source references. Count repeated callers of one implementation separately from duplicate implementations. |
| Dependency exposure | Count distinct direct incoming and outgoing modules from TypeScript-resolved imports. Distinguish type-only use, runtime use and transitive reach. Identify which consumers actually interpret the affected representation. |
| Data and state | Trace each distinct representation, parser, conversion, writable copy, writer and recovery path. Distinguish retained evidence and derived read-only projections from mutable authorities. |
| Existing capabilities | Identify active callers, predecessor-only behavior, independent uses and the failure handled by each guard. Document what supports an absence claim. |

For example, six direct calls to `parseSignedTaskBlockFromPlan` occur in five modules at this revision. See `src/daemon/{authority,stage}.ts`, `src/shell/sqlite.ts` and `ui/src/{ActivityWorkspace,DocumentWorkspace}.tsx`. They share a parser while exposing its input format to several layers. Separately, `src/daemon/execution-turn.ts:1023,1565` repeats the origin filter in two turn preparations. These are different kinds of evidence.

Record incomplete measurements as unmeasured with the reason. Resolve material gaps in [R1](../research.md#unresolved-facts). Preserve the scope, method and revision with the results so [PLAN](../implementation-plan/minimum-change-forecast.md) and [T35](../implementation-plan/diff-reduction-review.md) can compare like with like.
