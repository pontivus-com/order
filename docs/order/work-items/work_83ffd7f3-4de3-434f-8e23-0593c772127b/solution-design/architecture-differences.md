# AS IS → TO BE differences

[Sequence](../solution-design.md#solution-design-meta-plan) · Handoff from [integrated simplification](integrated-simplification.md) to [PLAN](../implementation-plan.md#exact-task-unitsdependenciesobjectives)

Use the following comparison in each relevant [DESIGN passage](../solution-design.md#design-decisions). Keep one decision for a shared responsibility and link every affected consumer to it.

| Part of the comparison | Evidence required |
|---|---|
| AS IS | Pinned R1 fact, current decision owner, representation, readers, writers and observed failure or cost. |
| Required outcome | R2 key, governing principle and behavior that must remain unchanged. |
| TO BE | Selected owner, admitted inputs, outputs, mutation path and applicable P4–P6 decision or contract. |
| Difference | State exactly what remains, moves, changes, disappears or must be added. Explain rejected smaller alternatives. |
| Consequence | Identify consumers that change, consumers protected from change, expected effect on complexity and the observation that would disprove the design. |

Check both directions. Each obligation needs an owner and a proof, even where its implementation stays unchanged. Every new concept or removal needs an evidenced difference. A preserved consumer can require verification without a production edit. Return uncovered facts to Research and resolve design conflicts before handing off.

PLAN derives work from the reviewed differences. A forecast task with no corresponding difference or necessary preservation proof can be removed.
