# Rough working-tree review — 2026-12-09 remediation candidate

**Status:** rough, non-exhaustive, operator-requested. Not a canonical authority and not an independent closure disposition. Scope: the current integrated working tree on `release/v0.6.0` (base `70d9309`) plus the in-flight worker patches. No in-depth semantic verification was performed for this note.

## 1. What the "API-T03 script" is

`tests/core/s9-daemon-decision.test.ts` grew from 275 to 587 lines. The added block is a single ~312-line case (`API-T03 derives exactly one successor across promotion return and restart`) built around an embedded template-literal program `apiT03Script` (starts at line ~279) that is handed to `bunEval`. That embedded program is not a production script and not an existing fixture extension. It dynamically imports `./src/daemon/run-history.ts`, `./src/core/stage-admission.ts` and `./src/daemon/stage.ts`, seeds a signed five-stage WorkItem, performs two real sign-off Returns (including A→B→A with identical bytes), commits entries, calls `wakePendingStageEntry`, and synthesizes event chains for fork, duplicate-consumption, wrong-target and legacy-no-consumption variants. The outer `it(...)` then holds a large hand-written result shape (~50 typed fields) and iterates a small `variations` array with repetitive `expect` calls.

Concrete consequences:

- The test owns its own miniature runtime/harness. A reader must decode a second program inside a string before learning what behavior is asserted.
- It repeats fixture construction that `seedSignoffScript` and the existing ACCEPT/RETURN cases already provide, contrary to §11.4's "table-drive using existing fixture preparation; do not repeat an entire provider journey for every variation".
- Most asserted propositions are string-pattern checks (`/^event_/`, `/^run_/`) over self-reported script outputs, not observations of persisted canonical state. This is weak evidence for a proof case that is supposed to establish exactly one successor across promotion return and restart.
- It is the single largest new artifact in the remediation and is the main driver of the test-file bloat the operator flagged.

**Disposition:** unacceptable as written. It should be replaced by a thin table-driven case over the existing ACCEPT/RETURN/restart fixture, with a handful of persisted-state assertions per variation. No production change is justified to accommodate it.

## 2. Test-generation pattern generally

The other newly added cases follow the same shape: long embedded `bunEval` programs in `tests/daemon-http-recovery.test.ts`, `tests/productive-certification.test.ts` and `tests/workbench-browser.test.ts`, with large inline result shapes. The pattern produces hundreds of lines per case, duplicates fixture setup across files, and makes the asserted proposition hard to see. It also caused all six integrated TypeScript errors (`tests/productive-certification.test.ts:4259–4274`, union-property access on `RunEventPayload`), which the owning worker repaired with local narrowing rather than by simplifying the test.

**Disposition:** rough rule going forward — new proof cases must extend the named existing case/fixture, assert persisted canonical facts, and stay small. Generated helper programs belong in the existing support harness (`tests/daemon-support.ts`), not inside `it(...)` bodies.

## 3. Workbench composition concentration

`ui/src/WorkItemWorkspace.tsx` is 2,324 lines (pre-existing at HEAD, enlarged by the remediation). Rough count: ~121 occurrences of hook/state/derivation markers (`useState`, `useMemo`, `useEffect`, inline `filter`/`find`/`some`). The component imports canonical decision owners (`workflow-observation.ts`, `stage-admission.ts`, `candidate-verification.ts`, `canonical.ts`) and then derives, inside the component body: reached stages, workflow step state, authority currentness and stale owner, material currentness, execution owner, recovery disposition, attention, rail items, acceptance input, mutation-disable rules, authoring-block reasons and resolved material. `ui/src/useWorkItemCommands.ts` (387 lines) in turn holds long mutation-config factories with substantial branch logic per command.

To be fair: the pure decisions are imported from their canonical owners rather than reimplemented in the component, so the letter of FCIS is largely respected. But the component is still a single place where nearly every derived fact and every mutation policy is recomposed and gated, which is exactly the "amalgamation" the operator describes and is brittle against DRY and separation of concerns. It also makes the browser the de-facto coordination point for admitted facts even when it does not create authority.

**Disposition:** record as an architecture debt item for a separate, authorized refactor. It is **not** in scope for this mandate ("do not redesign architecture", "do not perform unrelated source cleanup"), so no UI restructuring is authorized here. Only the four unused bindings removed in this candidate were touched.

## 4. Non-findings (to keep the review honest)

- The four original compile errors were real and are fixed; `tsc` blockers introduced by the generated tests were routed to their owners.
- The scoped Save reconciliation broadening in `server.ts` was real and is fixed.
- The anchorless atomic successor patch is transaction-local and reuses `createStageRun`'s writer; no second stage-start API was added.
- API-I01 independently returned PASS on authority coherence.

## 5. Recommended immediate actions (development continues under the existing mandate)

1. Do not accept the generated API-T03 case as final proof; reduce it before it is cited as evidence.
2. Prefer the existing fixture/case identities over new embedded scripts for T01/T02/T04/T05/T06; move any unavoidable helper program into `tests/daemon-support.ts`.
3. Keep UI changes limited to the defect-local correspondence this mandate allows; log the WorkItemWorkspace concentration for a later governed refactor, and do not silently repair it inside this remediation.
4. Re-run the integrated compile and selected-case checks after the test simplification rather than after each generated case.
