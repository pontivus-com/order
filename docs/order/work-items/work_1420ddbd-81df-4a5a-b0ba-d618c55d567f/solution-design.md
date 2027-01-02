<!-- Order template: change-design-v2; authority: GW-DOC-LIFECYCLE-CONTEXT-V2, GW-DOC-TECHNICAL-ARCHITECTURE-V2, GW-DOC-LIFECYCLE-CONTEXT-V5, GW-DOC-TECHNICAL-ARCHITECTURE-V4 -->

# Solution design — autonomous post-signoff implementation and QA operations

Order should finish approved work unattended even when the executing process disappears more than once. The unit of recovery is the outstanding signed obligation. A command may have finished without leaving a usable result, and a successful command may still leave the obligation unmet.

## Requirement-to-solution map

| Requirement | Current gap | Local design consequence |
|---|---|---|
| GW-FR-002-REPRODUCIBLE-AUTHORITY | A provider cannot request project commands through the current turn contract. | Resolve the signed command envelope alongside existing gates and expose only eligible operation ids. |
| GW-FR-003-DURABLE-BOUNDED-EXECUTION | Operational recovery counts lost daemon drives against the same budget as provider failures. | Separate those causes in the existing execution decision and reuse startup settlement and refill. |
| GW-FR-004-INDEPENDENT-VALIDATION | Gate membership alone cannot show which observation supported a verdict. | Offer actual eligible evidence to the reviewer and check its citations again at settlement. |
| GW-FR-005-LOCAL-WORKBENCH | The existing Run view lacks operation outcomes. | Extend event rendering without introducing workflow controls. |
| GW-FR-006-MINIMUM-VERIFIED-CANDIDATE | Independent task candidates cannot carry cumulative edits. | Keep all six changes in one candidate, with intermediate architecture feedback. |

## Canonical owner/affected boundaries

GW-DOC-WORK-LIFECYCLE-V3 §§2.2–2.4 and GW-DOC-VALIDATION-STANDARD-V1 §11 own the observable completion and intervention boundary. GW-DOC-CANONICAL-CONTRACTS-V4 §§7, 10, 13, 14, 21, 23, 25, 38 and 40 own the data, admission and recovery decisions. GW-DOC-EXECUTION-CONTROL-PLANE §14, GW-DOC-OPENCODE-INTEGRATION-V1 §6, GW-DOC-TECHNICAL-ARCHITECTURE-V4 and GW-DOC-WORKBENCH-COMPONENT-ARCHITECTURE-V2 own execution and presentation. The plan allocates the implementation. Earlier codification instructions are historical only.

## Existing capability/reuse, behavior to replace, and necessary new concepts

Reuse the signed PLAN, existing RunEvent stream, role projections, process-group custody, patch capture, candidate replay, evidence readers and QA settlement. Extend the strict schemas and pure execution decisions once. Replace the combined loss count and structural proof check. The only added durable facts are the signed operation and proof declarations, requests, results and reviewer citations defined by P6.

## Technical requirements/architecture

### Authorize and execute

Resolve each command before sign-off. The model selects an admitted id through its existing turn. The daemon validates the request again and the shell invokes the exact argument vector. Keep OpenCode permissions unchanged. For independent inspection, reproduce the current Git-visible state in a disposable checkout. An operation that depends on untracked build products outside that reproducible state must recreate them inside the copy or be refused. A trusted command can still access host resources, so the copy alone cannot authorize an untrusted command.

### Recover by inspecting outstanding work

After prior effects drain, reconcile any pending candidate publication before deciding to repeat work. For example, a verified patch whose terminal transaction was interrupted can be published once. An unfinished edit without publication evidence is abandoned. A reviewer interrupted after a producer published its candidate can replay that exact candidate. A crash after successful review can leave only QA settlement outstanding. The recovery path must distinguish these cases before starting a provider.

Most work needs only fresh execution in an isolated workspace. For a persistent change, use the signed resource check under §40 before execution. A crash between the effect and its result leaves an uncertain outcome. The next invocation checks current state even when the previous invocation left no usable evidence. Independent review verifies the resulting state separately. If the project cannot supply a safe check, exclude that command at sign-off.

### Verify and present

The independent reviewer receives the current candidate and eligible proof events. The daemon checks evidence identity and coverage mechanically and reuses the verdict at settlement. The Workbench displays what ran, what was refused or interrupted and what supported the verdict.

## Contracts/state/data-flow changes

Resolve manifest and signed PLAN → admit a role-limited request → execute under coordinator custody → commit the result → continue the turn or recover through §21 → verify the candidate under §38. Reconstruct task fields from signed PLAN bytes. No database migration, new scheduler, public route or second progress record.

## Decisions/rationale/rejected alternatives

Resuming an arbitrary dirty checkout would promote unverified bytes. Blind command replay could duplicate an external effect. A general rollback engine would require additional signed reverse operations and recovery of those operations. Rechecking the desired outcome avoids all three. Keep the independent final gates because intermediate checks describe a workspace that may still change.

## Compatibility/preservation

Preserve original Approval bytes and historical gate and reviewer evidence. Existing tasks gain no command authority. Keep the original checkpoint protocol, provider restrictions, explicit cancellation, authority handback and separation between candidate verification and delivery.

## Failure behavior

Transient access loss defers a check. Involuntary termination resumes the authorized action. A classified defect uses bounded correction. A human Cancel remains effective across restart. Changed authority, unsafe work, unresolved proof loss and exhausted entitlement retain their existing intervention paths. Recovery begins when the daemon starts again. Operating-system service supervision is outside this change.

## Validation obligations

The plan identifies the observable evidence needed at each step. In particular, compare a crash immediately before and immediately after a shared effect, repeated loss of the same reviewer, and restart after a committed verdict. The final candidate must have the same independently established obligations as uninterrupted execution.
