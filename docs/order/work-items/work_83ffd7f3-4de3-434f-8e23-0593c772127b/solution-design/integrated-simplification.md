# Integrated simplification and reduction assessment

[Sequence](../solution-design.md#solution-design-meta-plan) · After the [SD01–SD13 proposals](../solution-design.md#design-decisions)

Review the combined architecture against the same [baseline](../research/code-complexity-baseline.md). A reasonable local change can duplicate a capability proposed elsewhere. Trace representative success, refusal, interruption and historical reads across the entire workflow before accepting local savings.

| Candidate for reduction | Check across consumers |
|---|---|
| Markdown interpretation and provider reconstruction | Identify every remaining layout-dependent decision. Preserve exact human narrative, framing and independent authority evidence. |
| Lifecycle files, Git and legacy paths | Trace discovery, watchers, reconciliation, publication, staging, conversion and packaging. Account separately for repository identity, configuration rollback and project material. |
| Artifact identity and approval reconstruction | Compare equality, head selection, signed replay and freshness. Check that removing one conversion does not recreate it in another layer. |
| Readiness and Workbench | Trace recommendation, publication, consent, polling and stale responses. Identify duplicated policy while retaining command-time rechecks and stable feedback. |
| Verification dependencies | Trace fixture reachability and protected material. Distinguish redundant setup from independent proof of a separate failure mode. |

For each proposed removal, identify the last consumer and the surviving owner. For each addition, look for an overlapping proposal, redundant persisted value, forwarding layer or parallel representation. Count a shared removal once. Include supporting code added elsewhere when evaluating the net result.

Revise affected DESIGN decisions in place. Preserve the rejected alternatives and the evidence behind justified increases. Hand only the reconciled set to the [architecture comparison](architecture-differences.md).
