<!-- Order template: change-r1-v2; authority: GW-DOC-WORK-LIFECYCLE-V1, GW-DOC-LIFECYCLE-CONTEXT-V2 -->

# Existing execution and recovery paths

## Current state/absence

At Order commit `974eb2242742ba40199f25d44f4eb7d770e6980f`, the coordinator already supports signed gate checkpoints and fresh replacement Runs. Two implementation gaps prevent the requested outcome. The operational recovery decision counts daemon interruptions together with provider failures, and the current task and event schemas cannot express signed work commands with reviewer citations.

## Evidence

| Committed source | Finding |
|---|---|
| `src/core/execution.ts` · `decideOperationalRecovery`, `executionRecoveryBudgetIsExhausted` | Both loss causes feed the replacement decision. A second involuntary loss can block an unchanged task. |
| `src/core/contracts.ts` · `SignedTaskBlockSchema`, `RunEventPayloadSchema` | The strict task decoder accepts the current block. The prospective operation fields and events need implementation. |
| `src/core/provider-contract.ts` · `GATE_CHECKPOINT_REQUESTED` projection; `src/daemon/execution-turn.ts`, `src/daemon/validation.ts` · `runCheckpointGate` | A builder can request a signed gate and receive its result in the same session. This provides intermediate feedback while implementing the new capability. |
| `src/daemon/run-control.ts` · `cancelRunUnlocked` and `src/daemon/execution-settlement.ts` · `recoverInterruptedExecutionRun` | Explicit cancellation and startup recovery have distinct entry points. Preserve their different consequences. |
| `tsconfig.json`, `ui/src/run-event-presentation.ts` · `runEventDisposition`, `runEventPresentation` | The project typecheck includes two exhaustive event consumers. Extending the union without both handlers would break the first checkpoint. |

## Governing authority

GW-DOC-CANONICAL-CONTRACTS-V4 §§7, 21, 37.6, 38 and 40 and GW-DOC-EXECUTION-CONTROL-PLANE §§12–14 govern the gap assessment. GW-DOC-OPENCODE-INTEGRATION-V1 §6 limits provider capabilities.

## Affected producer→consumer path

The signed PLAN supplies task authority to the provider projection. The daemon admits requests, the shell performs effects and the daemon records evidence. Reviewer input, QA settlement and the Workbench consume those facts. Loss of a live session leaves only durable facts available to a successor.

## Downstream invariants

Preserve historical signatures, current task ownership, fresh workspace isolation, explicit Cancel and independent verification. Keep checkpoint evidence separate from final review.

## Unresolved facts

No observed candidate run yet establishes the proposed recovery or proof behavior. Installed runtime identity and actual signed material must be checked at admission. Source inspection provides no evidence of a prior Approval.

## Verdict

CONFIRMED. The existing decision and event paths explain why the requested behavior requires implementation. No new workflow engine is needed.
