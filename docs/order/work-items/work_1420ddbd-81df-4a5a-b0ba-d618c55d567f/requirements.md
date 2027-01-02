<!-- Order template: change-r2-v2; authority: GW-DOC-WORK-LIFECYCLE-V1, GW-DOC-LIFECYCLE-CONTEXT-V2, GW-DOC-SPECIFICATION-STANDARD-V2, GW-FR-096-LIFECYCLE-AUTHORITY-DISPOSITION -->

# Requirements for unattended implementation and QA

## P2 intent and R1 factual basis

The request applies GW-P2-CONTROLLED-WORK to delivery after sign-off. [R1](research.md) identifies the shared loss budget and the missing operation and proof carriers. The functional changes below are already reflected in the current lifecycle and validation owners. DELTA marks the concerns changed by this WorkItem across the documentation and implementation revisions.

## Functional authority disposition ledger

| Requirement | Disposition | Canonical owner |
|---|---|---|
| Signed operation authority and historical reconstruction | REFERENCE | GW-FR-002-REPRODUCIBLE-AUTHORITY |
| Unattended continuation after repeated involuntary interruptions | DELTA | GW-FR-003-DURABLE-BOUNDED-EXECUTION |
| Independent executable proof of approved outcomes | DELTA | GW-FR-004-INDEPENDENT-VALIDATION |
| Local inspection of operation and review evidence | REFERENCE | GW-FR-005-LOCAL-WORKBENCH |
| Minimum sufficient verified candidate | REFERENCE | GW-FR-006-MINIMUM-VERIFIED-CANDIDATE |

## Required observable outcome/delta

For GW-FR-003-DURABLE-BOUNDED-EXECUTION, compare two losses of the same action with an uninterrupted execution. Under GW-DOC-WORK-LIFECYCLE §2.4 the remaining authorized work can continue after each restart. For GW-FR-004-INDEPENDENT-VALIDATION, GW-DOC-VALIDATION-STANDARD §11.1 makes the evidence behind the independent verdict inspectable even when the original producer disappeared.

## Acceptance criteria

Use the five ledger rows in order to evaluate these observations on the candidate.

1. Compare a historical task and a newly authorized task. Only the latter may invoke its declared commands. Changing the signed material invalidates the affected authority.
2. Interrupt before and after a persistent effect. In both cases the desired state is reached once, with no duplicate publication or extra human start. Restoring a transient prerequisite allows progress.
3. A reviewer can trace each required outcome to eligible evidence. A refusal or evidence from a different candidate cannot establish it. Check mixed and all-no-op outcomes separately.
4. A user can match each displayed operation and verdict to the underlying event without gaining execution authority from the view.
5. The final diff and independent evidence cover the approved work without unrelated changes or delivery.

## Scope/exclusions

Cover the current local daemon, command execution, review and evidence display. Exclude service supervision, broader provider permissions, arbitrary external transactions and release automation.

## Failure/negative behavior

Compare a restart with deliberate cancellation, changed authority and actual provider or repair exhaustion. The latter retain their existing intervention paths. If the state of a shared effect cannot be established, do not repeat it on the strength of a fresh checkout.

## Material compatibility/security/performance constraints

Retain existing historical bytes and process custody. Confine trusted read-only commands to disposable copies and keep inherited values out of evidence. Use the existing scheduler capacity and readiness checks. No additional polling mechanism is required.

## Open product/authority questions

None identified for the stated outcome. Package admission and candidate evidence are separate checks recorded in the PLAN and R3.
