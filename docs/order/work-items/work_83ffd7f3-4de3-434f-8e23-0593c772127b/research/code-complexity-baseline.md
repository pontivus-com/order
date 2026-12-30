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

## Compiler-resolved consumers

At `1d724a5ed6199400efe68571c9d4ccc0b0fdd9d9` the four source trees above are unchanged. Run `node_modules/.bin/tsc --noEmit --explainFiles` (TypeScript 7.0.2). For each resolved local file, collect distinct importers from its “Imported via” entries within those four roots. These selected counts combine type and value references. They measure module exposure. A module can import other symbols from the same file, so the counts cannot establish how many consumers interpret a particular field.

| Imported module | Direct production and tooling importers | Direct test importers |
|---|---:|---:|
| `src/core/contracts.ts` | 116 | 42 |
| `src/core/canonical.ts` | 46 | 4 |
| `src/core/work-item-source.ts` | 26 | 23 |
| `src/core/authority-selection.ts` | 5 | 0 |
| `src/core/execution.ts` | 21 | 2 |
| `src/core/stage-admission.ts` | 31 | 12 |
| `src/core/workflow-observation.ts` | 12 | 0 |
| `src/shell/authority-bytes.ts` | 6 | 0 |
| `src/shell/sqlite.ts` | 38 | 42 |
| `src/daemon/approval-authority.ts` | 12 | 3 |
| `ui/src/useWorkItemObservation.ts` | 8 | 0 |

Following those edges recursively found no cycle. Core had no outgoing local edge outside core. Workbench imports into `src/` reached only core directly. This establishes dependency direction for the extracted imports. Dynamic loading, packaging, SQL, provider resources and behavioral ownership require the [consumer trace](../research.md#affected-producerconsumer-path).

Counting distinct direct and indirect importers by walking the reverse graph from each fixture gives 22 for `tests/external-opencode-api.ts`, 20 for `tests/workflow-browser-journey.test.ts`, 13 for `tests/stage-readiness-repair.test.ts` and eight for `tests/convert-work-items.test.ts`. The last has one direct importer, `tests/workflow-r3-repair-review.test.ts`. The sets overlap and cannot be added to estimate unique affected tests.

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
