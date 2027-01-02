# T35 independent diff reduction review

[Sequence](../solution-design.md#solution-design-meta-plan) · [I9 and T35](../implementation-plan.md#execution-waves)

The independent reviewer examines the exact frozen candidate against the signed baseline. Use the [R1 measurement definitions](../research/code-complexity-baseline.md), [forecast measures](minimum-change-forecast.md) and [actual evidence](implementation-evidence.md). Reconcile intervening baseline changes before attributing a reduction to this candidate.

For each measure report the baseline, forecast, actual value, actual minus baseline, variance from forecast and supporting evidence. Identify missing measurements explicitly. Inspect both the affected responsibilities and whole-scope totals. Explain whether the candidate eliminated complexity, redistributed it or introduced necessary behavior.

Review the diff for removable production changes, residual legacy paths, duplicate state, decisions or conversions, and unnecessary verification or documentation changes. Trace the consequences of removal through callers, failure, recovery and terminal evidence. Confirm that reductions preserve SoC, DRY, strict typing, FCIS, required behavior and independent proof.

Apply `GW-DOC-MINIMUM-CHANGE` §8. For `CHANGE_BLOAT`, identify the removable surface and why removing it is safe. Distinguish a local reduction from a design issue. Report findings without editing the candidate. Record the outcome and any required revalidation against the exact reviewed material in the existing independent review evidence.
