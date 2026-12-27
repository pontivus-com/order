<!-- Order template: defect-design-v2; authority: GW-DOC-LIFECYCLE-CONTEXT-V2, GW-DOC-TECHNICAL-ARCHITECTURE-V2 -->
# Solution design — readiness findings chat and complete closure

Status: **historical initial §11.2 solution at 96b4e37a**. This document records the original readiness-repair design and its initial blocker evidence. The demonstrated first-proposal, consent, Save, re-review and Approval handoff defects have a bounded corrective solution and implementation sequence in [readiness-approval-closure-solution-implementation.md](readiness-approval-closure-solution-implementation.md). The canonical P3/P6 owners remain normative; this historical design is not a competing current repair path.

Authority: `GW-DOC-CANONICAL-CONTRACTS` §11.2 is the single owner. This design
introduces no new `GW-*` identifier, no shadow specification, no parallel
representation, no waived review PASS and no provider-only consent. All other
documents keep only their local consequences and cite §11.2.

---

## 1. What the workflow step is for

When R3 finds a defect in an upstream document (R1/R2/DESIGN/PLAN), the owner
of that document currently has to be rerun to correct it. §11.2 replaces that
rerun with one exact human-confirmed correction:

1. R3 emits **one** repair proposal for the artifact named by its typed finding.
2. The human reviews that exact proposal in the normal stage chat and answers.
3. **Accept** writes the exact proposed bytes to the named file, registers a new
   `ArtifactRef`, appends a `READINESS_REPAIR_RECORDED` receipt, and emits a
   repair-bound `CONFORMANCE_PASSED`. No owning-stage rerun.
4. **Reject** discards the proposal and asks R3 to redo it; nothing is written.

The human may answer "no", ask a question, or say anything else. Those are
ordinary chat turns and must never write a file.

---

## 2. Interaction contract (all scenarios)

The proposal is presented in a read-only notice; **two explicit actions**,
built with the existing `WorkbenchAction` primitive (no new primitive, no form,
no textarea, no local CSS/theme state):

| Scenario | Human action | Required outcome |
|---|---|---|
| Proposal is correct | **Accept** | Write the exact proposal bytes under the current-hash guard; new ArtifactRef; receipt; repair conformance; dependency rebind; recomputed sign-off package |
| Proposal is wrong | **Reject** | Reject the proposal (`ARTIFACT_PROPOSAL_DISPOSITIONED`, `REJECTED`) and redo: start a fresh R3 proposal turn for the same finding; **no file write**, no receipt |
| Human wants to discuss | ordinary chat reply | `HUMAN_INPUT_RECEIVED`; no file write; R3 answers and may re-propose |
| File changed since the proposal was shown | Accept pressed | Refuse with `STALE`/`CURRENT_STATE_CONFLICT`; no write |
| Reply does not name the displayed proposal | Accept pressed | Refuse; no write |
| Consent arrives before the proposal | Accept pressed | Refuse; no write |

### 2.1 When the actions are available

`admittedReadinessReturnTarget` is derived from `STAGE_OUTCOME_PROPOSED` with a
`returnTarget` (`src/core/stage-admission.ts:1548-1557`) and the proposal is
selected on the same R3 Run (`currentStageConformanceRun`,
`src/core/stage-admission.ts:1737-1754`, which also admits a still-active run).
Accept/Reject render **only while that R3 Run is RUNNING or WAITING_FOR_INPUT
and an admitted repair proposal exists**. Once the Run is COMPLETED the
proposal is historical: the actions disappear and the operator uses the normal
Return/Advance controls. This is what makes the redo path below viable.

### 2.2 One consent path (no second competing flow)

The ordinary `ActivityComposer` stays a plain chat composer; its `onSubmitted`
in `ReadinessWorkspace.tsx:701` remains a refresh only. The **Accept button**
alone performs the repair sequence, directly through existing transports:

1. `api.submitRunInput(run.id, "Accept the exact repair proposal <id>",
   repairProposal.id)` → `HUMAN_INPUT_RECEIVED` with `requestEventId` equal to
   the proposal id (the consent event).
2. `api.submitReadinessRepair(workItem.id, command)` using that event's id and
   the exact proposal content.

There is no repair textarea, panel or extra chat flow.

### 2.3 Redo after Reject (concrete, no new Run-start dependency)

`POST /api/work-items/:id/runs` must **not** be used for redo:
`startStageRun` requires `ordinaryStageStartIsAdmitted` ("an unconsumed current
human phase selection", `src/daemon/stage.ts:1783-1788`), which does not exist
after a readiness finding, so a redundant Start is refused by
`src/daemon/server.ts:1275-1290`.

Redo instead uses the still-active R3 Run:

1. `api.rejectProposal(repairProposal.id)` → `POST /api/run-events/:id/reject`
   (`src/daemon/server.ts:1368-1380`, existing `ARTIFACT_PROPOSAL_DISPOSITIONED`
   / `REJECTED`). The run stays active.
2. `api.submitRunInput(run.id, "Propose a different exact correction for
   finding <findingId>", null)` → the R3 turn runs again and emits a new
   `ARTIFACT_PROPOSAL_CREATED` for the same finding-named target.
3. The new proposal replaces the displayed one; no file write, no receipt,
   no conformance event is produced by Reject.

If the Run is no longer active when Reject is pressed, the actions are disabled
(§2.1) and the operator uses the normal Return path — the design does not
invent a new Run-start or phase-selection authority.

### 2.4 Command guard fields — exact sources

`ReadinessRepairCommand` (`src/core/contracts.ts:1614-1637`) is built from:

| Field | Source |
|---|---|
| `expectedStage` | `workItem.stage` (`R3` or `AWAITING_SIGNOFF`) |
| `expectedApprovalId` | `api.listApprovals(workItem.id)` (`ui/src/http.ts:348`) latest id, else `null` |
| `expectedDecisionSequence` | `api.listWorkItemDecisions(workItem.id)` (`ui/src/http.ts:523`) last `.sequence`, else `0` |
| `expectedSourceSha256` | `workItem.sourceSha256` |
| `expectedRunId` | `selectedRun.id` |
| `expectedRunEventSequence` | `api.listRunEvents(run.id, 0)` (`ui/src/http.ts:495`) last `.sequence`, else `0` |
| `expectedPackageHash` | `api.getSignoffPackage(workItem.id)` (`ui/src/http.ts:489`) `.packageHash` only at `AWAITING_SIGNOFF`, else `null` |
| `target` | `readinessReturnTarget` (`src/core/stage-admission.ts:1548`) |
| `proposalEventId` | `repairProposal.id` |
| `consentEventId` | the `HUMAN_INPUT_RECEIVED` event returned by step 1 |
| `markdown` | `repairProposal.event.content` — the exact bytes shown |
| `justification` | the consent text from step 1 |

---

## 3. Blocker closure contract — what to deal with, how to deal with it

This is the authoritative resolution record for every blocker raised by the
read-only audit of the working tree at `96b4e37a`. Each row states the observed
defect (**what to deal with**), the exact owning file and change (**how to deal
with it**) and the **acceptance proof** that closes it. A row is closed only
when the named file carries the named symbol/branch *and* the named check
passes; prose agreement is not a closure. No row creates a new `GW-*`
identifier, shadow specification, waived review PASS, provider-only consent,
new module/service/DTO or parallel representation.

### B1 — Consent-to-command caller (the single path)

**What to deal with.** `ui/src/http.ts:560-574` defines `submitReadinessRepair`
but no module imports or calls it. `ReadinessWorkspace.tsx` has no Accept or
Reject action — the only `WorkbenchAction` in the repair area is the pre-existing
"Read readiness review" at `:733-743`. The only chat submission is
`ActivityComposer.onSubmitted` at `:701-703`, which refreshes; no `submitRunInput`
uses `requestEventId = proposal id`. The canonical endpoint at
`src/daemon/server.ts:1241-1245` is therefore unreachable from the browser: no
consent event can be created and no repair receipt can be admitted through the
UI.

**How to deal with it.** Keep `ActivityComposer.onSubmitted` refresh-only — it
is ordinary chat and must never submit the repair command (no second flow).
Render two existing `WorkbenchAction` controls immediately below the
exact-proposal notice (`ReadinessWorkspace.tsx:674-686`), enabled only when an
admitted `repairProposal` exists, `mutationsDisabled === false`, and the
selected R3 Run is `RUNNING` or `WAITING_FOR_INPUT` (§2.1). Accept handler, in
this exact order:

1. Build `ReadinessRepairCommand` from the §2.4 table: `expectedStage` =
   `workItem.stage`; `expectedApprovalId` = latest `listApprovals` id else
   `null`; `expectedDecisionSequence` = last `listWorkItemDecisions` sequence
   else `0`; `expectedSourceSha256` = `workItem.sourceSha256`; `expectedRunId` =
   `selectedRun.id`; `expectedRunEventSequence` = last `listRunEvents` sequence
   else `0`; `expectedPackageHash` = `getSignoffPackage().packageHash` only at
   `AWAITING_SIGNOFF`, else `null`; `target` = `readinessReturnTarget`;
   `proposalEventId` = `repairProposal.id`; `markdown` =
   `repairProposal.event.content`; `justification` = the consent text.
2. `const consent = await api.submitRunInput(run.id, "Accept the exact repair proposal <id>", repairProposal.id)`
   — `requestEventId` must be the proposal id, never `null`.
3. `await api.submitReadinessRepair(workItem.id, { ...command, consentEventId: consent.id })`.
4. Refresh canonical queries and route typed failures through `onMutationError`.

Reject handler (§2.3): `await api.rejectProposal(repairProposal.id)` then
`await api.submitRunInput(run.id, "Propose a different exact correction for finding <findingId>", null)`
on the **same** Run. Do not call `startInteractiveRun` (refused by
`ordinaryStageStartIsAdmitted`, `src/daemon/stage.ts:1783-1788`) and do not
`POST /api/work-items/:id/runs`. No repair textarea, panel or extra chat flow;
no new transport in `http.ts`.

**Acceptance proof.** Both actions present with `WorkbenchAction`;
`submitReadinessRepair` has exactly one importer/caller; `onSubmitted` still
only refreshes; `bunx tsc --noEmit` clean.

### B2 — Canonical type fields (preservation only)

**What to deal with.** None: the working tree already matches the canonical
owner, so this row is a preservation obligation, not an edit.

**How to deal with it.** Preserve `src/core/contracts.ts:1624-1625,1668-1669`
as the exact mirror of `docs/contracts/canonical-contracts.md:537-538` and
§11.2:779. Do not introduce a parallel receipt type or a second identifier.

**Acceptance proof.** The receipt schema parses a repair receipt carrying both
`proposalEventId` and `consentEventId` and rejects one missing either;
`bunx tsc --noEmit` clean.

### B3 — Exact binding of consent and postimage

**What to deal with.** `readinessRepairIsAdmitted`
(`src/core/stage-admission.ts:1585-1654`) checks the proposal tuple, artifact
identity, no active Run/Save/publication, upstream owner and package presence,
but never `consent.event.requestEventId === proposalEventId` and never that the
bytes to write equal `proposal.event.content`. The unit fixture uses
`requestEventId: null` (`tests/stage-readiness-repair.test.ts:61`) and is
admitted, so an unbound chat reply counts as consent. `repairReadinessArtifact`
hashes `command.markdown` (`src/daemon/artifact-commands.ts:303`) with no link
to the proposal. `stageRunInputRefusal` (`src/core/stage-admission.ts:1208-1241`)
has no allowance, so a reply whose `requestEventId` is the proposal id is
refused at `:1227`.

**How to deal with it.**

- Add a `postimage: string` argument to `readinessRepairIsAdmitted`; require
  `postimage === proposal.event.content` (exact string) and
  `consent.event.requestEventId === proposalEventId`, in addition to all
  existing checks (same R3 Run, `consent.sequence > proposal.sequence`, exact
  role/null layer/path/base, no active Run, no unresolved Save, no unsettled
  publication, strictly upstream owner, package hash at `AWAITING_SIGNOFF`).
  Pure core only — do not import `sha256` from `src/shell/runtime.ts:93`.
- `submitReadinessRepairUnlocked` (`src/daemon/stage-settlement.ts:543-630`)
  passes `command.markdown` as `postimage` after schema parse.
  `repairReadinessArtifact` keeps the exact current-hash CAS and
  distinct-postimage guard (`src/daemon/artifact-commands.ts:303-306`); hashing
  `command.markdown` then binds to the same exact string core checked.
- Before the `if (!stageInputIsAdmitted(interaction, requestEventId))` at
  `stageRunInputRefusal:1227`, admit when `interaction.tag` is `"OPEN"` or
  `"REQUIRED_INPUT"` and `requestEventId` equals the id of an admitted repair
  proposal on that same R3 Run (use the B9 shared predicate). Do not change
  `stageInputIsAdmitted` (`:571-580`), do not relax PROCESSING/CLOSED, other
  stages, or ordinary chat with `requestEventId = null`.
- `justification` must be the nonblank text of that same consent event.

**Acceptance proof.** Core refuses a consent with a different `requestEventId`;
refuses a `postimage` differing from proposal content; ordinary chat is still
refused by `stageRunInputRefusal`; literal-oracle test covers each case.

### B4 — Receipt/conformance consumption (the §12 no-Run branch)

**What to deal with.** `repairReceiptEventId` is written at
`src/daemon/stage-settlement.ts:621` and declared at `src/core/contracts.ts:1891`
but read nowhere. The repair `CONFORMANCE_PASSED` has `evidence: []` (`:620`).
There is no `repairEvidenceForReceipt`, `conformanceEventMatchesRepair` or
`admittedRepairCompletion`, and no `repairReceiptEventId` branch in
`readStageConformanceFeedback` (`src/daemon/stage-feedback.ts:233`).
`admittedStageCompletion` is still three-argument
(`src/core/stage-admission.ts:1707-1711`) and all eight call sites are
unchanged. The §12:800 / §11.2:783 no-Run branch and v2 feedback substitution
are therefore inert and the package still expects provider feedback.

**How to deal with it.**

1. Core `src/core/stage-admission.ts`: pure
   `repairEvidenceForReceipt(receipt, artifact): readonly EvidenceRef[]` —
   non-empty, carrying `artifactRefId`, `postimageSha256`, `proposalEventId`,
   `consentEventId` in existing EvidenceRef fields; no new EvidenceRef field.
2. Core `src/core/governance.ts` beside `conformanceEventMatchesRun` (`:615`):
   pure `conformanceEventMatchesRepair(payload, receipt, artifact, contextHash)`
   true iff `payload.tag === "CONFORMANCE_PASSED"`,
   `payload.repairReceiptEventId === receipt.id`, `payload.stage ===
   receipt.event.owner`, the single output ArtifactRef is the receipt's, hash
   matches postimage, `contextHash` is the repaired context, evidence is
   non-empty, and **no `STAGE_COMPLETED` is required**.
3. Core `src/core/stage-admission.ts`: extend `admittedStageCompletion` with
   optional `decisions`, `artifacts` and repaired `contextHash`; when the last
   human decision for that owner is a `READINESS_REPAIR_RECORDED` and
   `conformanceEventMatchesRepair(...)` holds, return the repair-derived
   completion without a `STAGE_COMPLETED`. Add pure `admittedRepairCompletion`
   for the cross-Run event emitted at `src/daemon/stage-settlement.ts:615` with
   `stage = owner`.
4. Update all eight call sites to pass repair context where it exists:
   `src/core/workflow-observation.ts:171,254`,
   `src/core/stage-admission.ts:472,1806,1927`,
   `src/daemon/run-history.ts:326`, `src/daemon/authority.ts:487,988`. Callers
   with no decisions/artifacts keep the ordinary branch via defaults. Consume
   `admittedRepairCompletion` in `src/daemon/authority.ts` and
   `src/daemon/coordinator.ts:506-510`.
5. `src/daemon/stage-settlement.ts:620`: replace `evidence: []` with
   `repairEvidenceForReceipt(receipt, next)`; keep
   `repairReceiptEventId: receipt.id`.
6. `src/daemon/stage-feedback.ts:233` `readStageConformanceFeedback`: branch on
   `repairReceiptEventId != null` → return `repairEvidenceForReceipt(...)` instead
   of captured provider feedback (the §12:800 v2 substitution); ordinary
   conformance unchanged.
7. No new event stream, state field or DTO — all through existing
   `CONFORMANCE_PASSED`, `WorkItemDecision` and `EvidenceRef`.

**Acceptance proof.** Repair `CONFORMANCE_PASSED` carries non-empty evidence;
`readStageConformanceFeedback` substitutes it for v2;
`admittedRepairCompletion` true with no `STAGE_COMPLETED`; mismatched
receipt/hash/artifact refused; ordinary completions unchanged.

### B5 — Provider tuple and prompt

**What to deal with.** `admittedProposalTuples`
(`src/daemon/proposal-publication.ts:99-105`) has no `repairContext`; all seven
call sites are unchanged; `src/daemon/stage-prompt.ts:290,292` still instruct R3
never to repair in place; `src/core/provider-contract.ts` and
`src/core/work-item-source.ts` are untouched. The repair tuple predicate is
duplicated inline in `src/daemon/stage.ts:189-197,544-552` and
`src/daemon/stage-feedback.ts:120-126`.

**How to deal with it.**

- Extend `admittedProposalTuples(workItem, stage, authority, project, material = [], repairContext?: { run: Run; events: readonly RunEvent[] })`.
  When `stage === "R3"` and the B9 shared predicate returns a target, append
  exactly one tuple `{ role: target.role, authorityLayer: null,
  targetPath: target.repositoryPath, baseSha256: target.sha256 }`; with no
  context, behavior is unchanged.
- Pass `{ run, events }` at `src/daemon/stage.ts:191,437,543` and
  `src/daemon/stage-settlement.ts:723`; keep no repair context at
  `src/daemon/proposal-publication.ts:360,384,399` (re-resolve line numbers
  after edits).
- Replace the inline predicates with the single B9 shared helper in `stage.ts`
  and `stage-feedback.ts`; the tuple then flows from one source into the prompt
  (`src/daemon/stage-prompt.ts:59-65`), provider schema
  (`src/core/provider-contract.ts:172-174,515-516`) and admission
  (`src/core/stage-admission.ts:1355-1360`).
- Correct `src/daemon/stage-prompt.ts:290,292`: replace "R3 must never repair the
  PLAN or DESIGN artifact in place" and "R3 still never repairs it in place"
  with: on a typed finding R3 may emit exactly one `ARTIFACT_PROPOSAL_CREATED`
  for the finding-named upstream artifact **only when the human chat reply in
  that Run confirms the correction**; otherwise it only revises the readiness
  assessment; no in-place edit of signed bytes, no repair receipt, no consent,
  no conformance event and no owning-stage rerun. All other conformance
  questions are unchanged. WorkItem source becomes an allowed target only under
  its own canonical owner (`src/core/work-item-source.ts`), never by this design.

**Acceptance proof.** R3 context has exactly one repair tuple; non-R3 contexts
have none; prompt no longer contradicts §11.2; provider cannot emit a receipt,
consent or conformance event.

### B6 — Deployment

**What to deal with.** `GET /api/health` returns
`{"status":"ok","version":"0.5.0"}`; daemon PID 21555 started 05:56 runs
`~/.local/share/pontivus-order/app/src/cli.ts`; installed `src/**` and `ui/src/**`
(Dec 18) and both `dist/assets` trees (repo Dec 17, installed Dec 18) contain no
`submitReadinessRepair` or "Exact repair proposal"; the target signoff-package
returns HTTP 401, not 200 on a new build.

**How to deal with it.** Follow §B6 exactly:

1. Copy the modified `src/**` and `ui/src/**` from the single authorized checkout
   into `~/.local/share/pontivus-order/app`. No second checkout or worktree.
2. Rebuild in both places with
   `node node_modules/vite/bin/vite.js build` (`pontivus-order.toml:346-351`).
   Assert a built `dist/assets` chunk contains `submitReadinessRepair` and
   "Exact repair proposal".
3. Restart the daemon and confirm `GET /api/health` on port 7347 reports `0.6.0`,
   not `0.5.0`.
4. With a browser session, confirm
   `GET /api/work-items/3c02cce5-…/signoff-package` is **200 on the new build**
   with the recomputed hash. A 401 without a session is not proof and is not the
   final state.

**Acceptance proof.** Exact command outputs recorded; health version `0.6.0`;
signoff-package 200 on the new build; no stale dist strings.

### B7 — Test bounded and sufficient

**What to deal with.** The file is 91 lines with two helpers and literal oracles,
but `makeInput` spans lines 37-75 = 39 lines, violating
`docs/requirements/validation-standard.md:127` (≤25 lines/function). Only two
tests/eight assertions exist; there are no binding-mismatch cases and no
daemon-side cases.

**How to deal with it.**

- Keep the single authorized file `tests/stage-readiness-repair.test.ts`; no
  other test file, no whole-suite run.
- Move fixture construction to module-level constants (`BASE_TARGET`,
  `BASE_RUN`, `BASE_EVENTS`, `BASE_ARTIFACTS`) so `makeInput` only applies
  overrides and is ≤25 lines; keep exactly two helpers (`makeInput`,
  `admitted`) — do not add a third or relocate bodies into scenario modules.
- Add literal-oracle cases (direct `toBe(true|false)`): correct accept at R3;
  accept at `AWAITING_SIGNOFF` with exact package hash; stale artifact bytes;
  owner R3; active Run; missing advisory; post-signoff without package hash;
  consent `requestEventId` naming a different proposal; `postimage` differing
  from `proposal.event.content`; unrelated chat (`requestEventId = null`).
- Add daemon-side cases with existing fixtures: `submitReadinessRepairUnlocked`
  appends exactly one `READINESS_REPAIR_RECORDED` with both ids and non-empty
  repair evidence, registers one new ArtifactRef without mutating the old one,
  stores dependency edges, emits repair `CONFORMANCE_PASSED` with
  `repairReceiptEventId`; `admittedRepairCompletion` true with no
  `STAGE_COMPLETED`; `readStageConformanceFeedback` substitutes repair evidence
  for v2; mismatch/duplicate/stale guards throw and write nothing.
- Run only `bun test tests/stage-readiness-repair.test.ts`; report pass/fail and
  exit code. Test edits remain under the explicit named authorization in the
  task prompt, not autonomous authoring.

**Acceptance proof.** File ≤150 lines, each function ≤25 lines, ≤2 helpers,
literal oracle for each named case; the single test command passes.

### B8 — Rejected design file

**What to deal with.** Untracked
`docs/order/work-items/work_3c02cce5-…/readiness-repair-ui-design.html`
(10,699 bytes) is still present, contrary to plan line 32 and §B8.

**How to deal with it.** Delete exactly that file; no other work-item document
is removed. Re-run `git diff --check -- docs/`.

**Acceptance proof.** File absent from `git status`; `git diff --check -- docs/`
exit 0.

### B9 — DRY/SoC: one pure predicate

**What to deal with.** There is no shared `admittedReadinessRepairProposal`; the
tuple match is duplicated in `src/daemon/stage.ts:189-197`,
`src/daemon/stage.ts:544-552`, `src/daemon/stage-feedback.ts:120-126` and
`ui/src/ReadinessWorkspace.tsx:208-223`, putting admission-shaped logic in the
browser.

**How to deal with it.** Define one pure helper in
`src/core/stage-admission.ts`:
`admittedReadinessRepairProposal(workItemId, run, events): { target: ReadinessReturnTarget; proposal: Extract<RunEventPayload, { tag: "ARTIFACT_PROPOSAL_CREATED" }> } | null`,
built from `admittedReadinessReturnTarget` and `currentStageConformanceRun` with
the exact role/null-layer/path/base match. Consume it in `src/daemon/stage.ts`
(both sites), `src/daemon/stage-feedback.ts`, `ui/src/ReadinessWorkspace.tsx`,
`admittedProposalTuples` and `readinessRepairIsAdmitted`. No new module,
service, DTO or state owner; the browser only calls the core predicate and
presents its result.

**Acceptance proof.** One definition, named consumers only; no inline tuple
match remains outside core.

### B10 — UI primitives and accessibility

**What to deal with.** The prior status "already compliant" was wrong: no
Accept/Reject actions existed, so the required explicit consent controls were
absent. Runtime accessibility has not been confirmed on any deployed build.

**How to deal with it.** Findings remain read-only; `ActivityComposer` remains
the only chat composer; the exact proposal stays in `WorkbenchNotice` +
`Markdown` (`ui/src/ReadinessWorkspace.tsx:674-686`); Accept/Reject use the
existing `WorkbenchAction` primitive (B1). No raw textarea/repair form/panel, no
new primitive, no local CSS/color, no second theme state. Labels, `name`,
`aria-live`, focus-visible, hover, keyboard submit, reduced-motion and dialog
focus stay owned by the approved primitives — do not reimplement or suppress
them. After B6 deployment, run the manual smoke and record each result.

**Acceptance proof.** No local overrides of those attributes; smoke results
recorded on the new build; no disabled primitive or suppression added.

### B11 — Guard-field CAS completeness (`expectedApprovalId`)

**What to deal with.** `ReadinessRepairCommandSchema` declares
`expectedApprovalId` (`src/core/contracts.ts:1617`) and design §2.4 sources it
from the latest approval, but `submitReadinessRepairUnlocked`
(`src/daemon/stage-settlement.ts:546-585`) never compares it with current state.
A command built against a stale or foreign approval is therefore admitted,
unlike every other guard field.

**How to deal with it.** In the daemon guard recheck require
`command.expectedApprovalId === null` at `R3` (pre-signoff has no current
Approval); at `AWAITING_SIGNOFF` require a non-null id equal to the current
Approval id and refuse otherwise before any effect. Keep the existing
`expectedStage`/`expectedSourceSha256`/`expectedDecisionSequence`/`expectedRunId`/
`expectedRunEventSequence`/`expectedPackageHash` checks.

**Acceptance proof.** Stale, foreign and missing approval ids are refused with
no write; the exact current approval id is admitted; `bunx tsc --noEmit` clean.

### B12 — Preservation of already-correct canonical paths

**What to deal with.** Three paths are already correct in the working tree but
are touched by T2/T4: `humanAcceptedStageArtifact` last-receipt-wins with
current-byte proof (`src/daemon/authority.ts:617-645`), the guarded write/new
ArtifactRef/dependency edges (`src/daemon/artifact-commands.ts:245-391`,
`src/daemon/stage-settlement.ts:622-624`), and the recomputed sign-off package
hash (`src/daemon/stage-settlement.ts:565-569`). A refactor can silently regress
them.

**How to deal with it.** Preserve those behaviors: the repair receipt still
selects the new owning-stage ArtifactRef only with matching current bytes; the
postimage differs from current bytes and is written under the exact-hash guard;
dependency edges are stored; no Approval or historical ArtifactRef is mutated;
the package hash is recomputed from the new closure. Do not replace them with a
parallel representation.

**Acceptance proof.** Behavior unchanged after T2/T4; package hash recomputed
from the repaired closure; no signed member rewritten; verified by the
daemon-side cases in B7 and the T8 signoff-package 200 check.

### B13 — Daemon-side proof routing (resolved)

**What to deal with.** B7/T6 requires daemon-side receipt/conformance/edge-effect
cases, but a `CoordinatorRuntime` fixture (Git repo, SQLite, WorkItem/Run setup —
existing examples take roughly 45 lines, e.g.
`tests/stage-command-return.test.ts:23-67`) cannot share one ≤150-line file with
the core binding cases under ≤25 lines/function and ≤2 helpers.

**How to deal with it.** Route the proof by layer without weakening the test
rule. T6's single bounded file proves the **pure core** contract: proposal and
consent admission, `requestEventId`/postimage binding mismatches, stale bytes,
non-upstream owner, active Run, missing advisory and post-signoff refusal. T8's
authorized deployment smoke proves the **daemon-side** effects on the new build
by exercising the real Accept and Reject flows: exactly one
`READINESS_REPAIR_RECORDED` with both ids and non-empty repair evidence, one new
ArtifactRef without mutating the old one, dependency edges, repair-bound
`CONFORMANCE_PASSED` consumed with no owning-stage Run, recomputed package hash,
`signoff-package` 200; and on Reject a new proposal on the same R3 Run with no
write. No rule is relaxed: no third helper, no scenario-module relocation, no new
test file and no whole-suite run.

**Acceptance proof.** Every pure-core case has a literal oracle in the bounded
test; every daemon-side effect above is asserted in the T8 smoke record on the
deployed `0.6.0` build; `docs/requirements/validation-standard.md:127` unchanged.

---

## 4. End-to-end trace (expected after implementation)

Accept path: R3 typed finding → one exact proposal already shown in the
read-only notice → operator presses **Accept** →
`submitRunInput(..., requestEventId = proposal id)` records the consent
`HUMAN_INPUT_RECEIVED` → `submitReadinessRepair` → core exact-bytes admission →
guarded write + new ArtifactRef → `READINESS_REPAIR_RECORDED` receipt →
repair-bound `CONFORMANCE_PASSED` with non-empty evidence → v2 feedback
substitution → dependency rebind → recomputed sign-off package → HTTP 200 on
the deployed build.

Reject path: same start → operator presses **Reject** →
`rejectArtifactProposal` emits `ARTIFACT_PROPOSAL_DISPOSITIONED/REJECTED` →
chat input on the **same still-active R3 Run** → R3 emits a new proposal for the
same finding. No file write, no ArtifactRef, no receipt, no conformance event.
Ordinary chat ("no" or a question) is the existing composer only and never
reaches the repair endpoint.

---

## 5. Implementation order and verification

Follow the order below; it is also the order of the associated tasks in
`implementation-plan.md`, which carries the executable task record.

1. T0: B8 delete the rejected HTML; B2 preserve the canonical type fields.
2. T1/T2: B9 shared pure predicate → B3 exact binding in core and daemon.
3. T3: B1 the single consent caller and the Accept/Reject actions.
4. T4/T5: B4 receipt/conformance consumption → B5 provider tuple and prompt.
5. T6: B7 test reshaping under the named authorization.
6. T7: four bounded checks — `bun run format:check`, `bun run lint`,
   `bunx tsc --noEmit`, `bun test tests/stage-readiness-repair.test.ts`.
7. T8: B6 deployment and manual a11y smoke, then re-audit. No whole-suite run,
   no commit or push without separate authorization.
8. T9 (B11) executes with T4 and before T6; T10 (B12) is the preservation
   recheck across T2/T4/T6. B13 routes daemon-side proof to the T8 deployment
   smoke so the bounded test stays within its limits.

Section 3 is the closure contract: each B-row's **Acceptance proof** is the
condition for calling that row closed. The feature may be called complete only
when every row in §3 is proven closed — including deployment on the new build
and all four checks passing — and no new blocker is introduced by the fixes.
