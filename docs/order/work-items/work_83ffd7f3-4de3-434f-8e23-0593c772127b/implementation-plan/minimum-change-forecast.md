# Minimum-change forecast method

[Sequence](../solution-design.md#solution-design-meta-plan) · Apply in [PLAN before A4](../implementation-plan.md#minimum-change-forecast)

Use the reviewed [architecture differences](../solution-design/architecture-differences.md) and [R1 measurement method](../research/code-complexity-baseline.md). Reconcile any change between the research revision and the proposed signing baseline. Identify unrelated changes separately so they do not inflate projected savings.

## Forecast the smallest sufficient scope

For each retained step name the requirement, owner, affected paths and symbols, expected additions, modifications, moves and deletions. Include contracts, state, schema, dependencies, configuration, migration, public interfaces, resources, documentation and separately authorized verification work. Explain why each new concept is needed and which alternative was rejected. Identify the last consumer that must move before a deletion.

Estimate ranges where exact quantities are unknowable. State assumptions and confidence. Count a replacement as both removal and addition. Count a move once on each side with zero net saving. Keep tests and supporting assets separate from production totals. Reconcile shared work once across the complete candidate.

## Comparison to carry into review

| Measure | Forecast to compare with AS IS and actual delivery |
|---|---|
| Production size | Added and removed lines, net difference and resulting size for affected code and the full measured roots. |
| Decision complexity | Branches and nesting removed, retained or introduced across the same responsibility, including extracted helpers. |
| Semantic duplication | Independent decision implementations retired and their remaining owners. |
| Representations and mutable state | Redundant shapes, copies and writers removed or introduced. |
| Conversions | Parsing, serialization and mapping paths removed or added at each boundary. |
| Legacy paths | Predecessor-only execution paths retired, with preserved independent capabilities identified. |
| Coupling | Direct dependency changes and consumers gaining or losing representation knowledge. |

Apply `GW-DOC-MINIMUM-CHANGE` §§6–10. Seek a material net reduction in code and complexity. Explain growth against required behavior or architecture and challenge savings that move complexity elsewhere. A line-count target alone cannot justify a deletion. Pass the reconciled forecast to [R3](../readiness-review/minimality-review.md).
