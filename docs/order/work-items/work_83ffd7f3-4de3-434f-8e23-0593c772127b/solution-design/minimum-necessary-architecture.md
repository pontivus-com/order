# Minimum necessary architecture and code

[Sequence](../solution-design.md#solution-design-meta-plan) · Before deciding [SD01–SD13](../solution-design.md#design-decisions)

Use the reviewed [R1 baseline](../research/code-complexity-baseline.md) and [R2 preservation constraints](../requirements.md#preservation-before-simplification). These establish what exists and what must remain. If a factual gap changes the comparison, return it to R1.

## Compare alternatives for each responsibility

Apply `GW-DOC-MINIMUM-CHANGE` §§1–7, `GW-DOC-SYSTEMS-GOVERNANCE-PYRAMID-V1` §4 and `GW-DOC-TECHNICAL-ARCHITECTURE` §§5–8. Start with the existing capability. If it already satisfies the obligation, record no change. Otherwise work through these questions in order.

| Option | Question to answer with evidence |
|---|---|
| Eliminate | Can the behavior disappear under adopted scope? Which callers, recovery paths and obligations would remain? |
| Reuse | Which existing capability already supplies the required fact or effect? |
| Consolidate | Which independent decisions compute the same meaning? Can consumers use one owner directly? |
| Simplify | Which invalid combinations or branches can a closed type exclude? Which boundary checks remain necessary for untrusted input? |
| Correct | Can the current owner satisfy the remaining outcome with a local correction or minimal extension? |
| Decompose | Which independently changing responsibility or effect requires separation? What is the smallest same-layer split that preserves dependency direction? |
| Introduce | Which requirement remains unsatisfied? Justify every new concept, contract, state field or dependency and its full lifecycle. |

Compare options against identical success, failure, interruption and preservation cases. Examine strict typing, pure decisions, effect isolation, one semantic owner, clarity and verifiability. Reject apparent savings that transfer policy into a caller, discard evidence or weaken an invariant.

## Apply the comparison

For example, removing lifecycle Git commands could strand setup and rollback if they share identity operations. Trace the remaining callers before choosing whether to keep, narrow or split that capability. Similarly, fewer parser calls can leave the same decision duplicated across browser and daemon.

Record the selected option and the reason the next smaller alternative fails in the owning DESIGN passage. Include affected consumers, expected removals and any new complexity. Pass these decisions to the [integrated review](integrated-simplification.md).
