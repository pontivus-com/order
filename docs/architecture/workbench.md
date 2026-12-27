# Workbench technical architecture

**Status:** Binding P4 technical design  
**Canonical concern ID:** `GW-DOC-WORKBENCH-COMPONENT-ARCHITECTURE`  
**Versioned concern ID:** `GW-DOC-WORKBENCH-COMPONENT-ARCHITECTURE-V2`  
**Pyramid layer:** P4 technical architecture

## 1. Purpose

This document is the technical owner for the Order Workbench realization under `GW-DOC-WORKBENCH-UX-V2`.

It resolves the state-machine, transition, observation, command-admission, browser-reconciliation, renderer-coverage, component-language and spatial-design obligations deliberately left open by the functional design. It is the canonical technical owner for how Order Workbench services are constructed and composed. Exact theme, visual-token and stylesheet governance is owned separately by `GW-DOC-WORKBENCH-THEME-V1`; this document owns the integration boundary requiring every primitive/renderer to consume that theme language. It does not preserve the superseded 0.3.0 component/spatial/visual implementation where that implementation conflicts with current authority.

The implementation remains a functional-core / imperative-shell system. This design does not introduce a workflow framework, service/object graph, DTO layer, browser workflow store, event bus or second canonical state representation.

## 2. Governing authority

The realization conforms to:

- `GW-DOC-WORKBENCH-UX-V2`, including its functional state-transition model and §22 binding functional requirements;
- `GW-DOC-WORK-LIFECYCLE §2.1-§2.3` for the canonical cross-step lifecycle relation;
- `GW-DOC-LIFECYCLE-CONTEXT` for stage decision/context/conformance boundaries;
- `GW-DOC-VALIDATION-STANDARD-V1` for post-signoff failure classification;
- `GW-DOC-TECHNICAL-ARCHITECTURE` for FCIS/SoC topology and module/dependency ownership;
- `GW-DOC-CANONICAL-CONTRACTS` for canonical P6 data, persistence and transport;
- `GW-DOC-WORKBENCH-THEME-V1` for exact theme tokens, visual-role mapping, root theme activation and stylesheet governance;
- `GW-P1-FCIS`, `GW-P1-SOC`, `GW-P1-DRY`, `GW-P1-STRICT-TYPING`, `GW-P1-CANONICAL-OWNERSHIP`, `GW-P1-EXPLICIT-FLOW` and `GW-P1-MINIMUM-CHANGE`.

## 3. Technical thesis

The existing canonical domain owners remain sufficient:

```text
WorkItem
WorkItemDecision
Run
RunEvent
ArtifactRef
Approval
ExecutionTask
WorkItemSourceSnapshot / diagnostics
```

No new persisted `WorkflowState`, `WorkbenchState`, `TurnState`, `ReachedStage`, workflow-state table, transport aggregate, DTO/view-model family or browser-owned mirror is introduced.

`src/core/lifecycle.ts` remains the **single browser-safe pure workflow-semantics owner** already authorized by `GW-DOC-TECHNICAL-ARCHITECTURE`. Within that owner, mutation and observation are separate pure function families:

- **mutation semantics:** admitted lifecycle causes, stage/status/outcome transitions, block/resume and upstream-return routing;
- **read-only workflow semantics:** reach, STAGE interaction, proposal-decision/adoption state, material currentness, execution owner/validation boundary, recovery route, observation coherence, current attention and workflow-rail projection.

This is one semantic owner, not one aggregate state object. The function families remain independently testable and neither owns UI selection/rendering. No new core module is required by this design; ordinary architecture-preserving decomposition remains available only if implementation evidence later proves the existing module has acquired a genuinely separate responsibility under the global P4 cohesion law.

The missing behavior is realized through:

1. closed pure transition and workflow-state decision functions over the existing canonical typed values;
2. closed STAGE-turn event-batch validation;
3. effectful daemon commands that re-check current state at the commit boundary;
4. explicit read-versus-reconcile separation;
5. browser observation of the existing canonical values with a deterministic coherence barrier;
6. one-way rail/current-attention projections into stable Workbench primitives.

The in-memory `runtime.stageTurnTasks` map remains process-occupancy bookkeeping only. It is never persisted, transported or treated as workflow authority.

## 4. Pure workflow-state and transition policy

The pure core exposes a closed decision language. These values are ordinary TypeScript discriminated unions/enums used for policy decisions; they are not Zod schemas, persistence records, HTTP payloads or browser stores.

### 4.1 Cross-step WorkItem transitions

`src/core/lifecycle.ts` remains the sole pure owner of WorkItem lifecycle transition policy.

Every daemon mutation of `WorkItem.stage`, `WorkItem.status` or `WorkItem.outcome` must obtain the next lifecycle tuple from that owner. Daemon/shell code must not invent an ad-hoc stage/status/outcome assignment.

The owner retains/refines the existing transition functions rather than introducing a generic state-machine dependency:

- human phase selection/acceptance/Return;
- phase-preserving source/artifact invalidation;
- current-stage block;
- current-stage resume;
- explicit sign-off transition;
- signed delivery pause and explicit human handback;
- aggregate execution completion.

GW-DOC-WORK-LIFECYCLE owns phase selection and edit/invalidation consequences; GW-DOC-CANONICAL-CONTRACTS §11.1 owns exact human receipt/command admission and stage Run entry. Workbench consumes those pure decisions and persisted receipts. Run controls and stale-material diagnostics do not select an authoring phase. Explicit human Start Research selects R1 and entitles its ordinary Run after material preparation.

### 4.2 Derived STAGE Run interaction

`src/core/stage-admission.ts` owns the browser-safe pure interaction derivation from one canonical `Run` and its ordered `RunEvent[]`. One acyclic pure classifier in `src/core/canonical.ts` identifies §11.2's exact paired consent from the ordered same-Run history; stage admission and provider-trigger readers consume it. A single-event tag-only trigger check cannot distinguish repair consent.

Conceptually:

```text
stageRunInteraction(run, events)
  -> PROCESSING
   | OPEN
   | REQUIRED_INPUT(requestEventId)
   | CLOSED
```

This is a pure decision value only. It is not a Zod schema, persisted record, HTTP response model or browser state store.

Derivation rules:

- terminal Run status -> CLOSED;
- `WAITING_FOR_INPUT` requires exactly one unresolved `HUMAN_INPUT_REQUESTED` and derives REQUIRED_INPUT with that exact event id;
- an active STAGE Run whose latest **productive** turn trigger (`STAGE_STARTED` or ordinary `HUMAN_INPUT_RECEIVED`) has no later complete provider-result batch derives PROCESSING; the adjacent §11.2 repair-consent/adoption-intent pair is nonproductive and never creates a turn trigger;
- an active STAGE Run whose latest turn has settled without required input/block/completion derives OPEN only with the substantive final-message evidence required by P6 §10, including a typed proposed outcome; control, diagnostic and partial events alone do not settle OPEN;
- contradictory/malformed event history is invalid canonical state and fails closed rather than being prioritized heuristically.

The UI and daemon use this same pure function. `Run.status === "RUNNING"` is never used as Send eligibility.

### 4.3 STAGE provider-turn grammar

A pure core function validates the complete provider-result array before any event from that array is persisted.

Consume the single P6 §§10–11/25 provider and decision grammar. Validate the complete batch against the exact linked draft head, question, offered material and accepted outcome/turn entitlement. Unaccepted draft coexists with question/dialogue. Provider-only completion, invalid supersession, foreign/stale decision or contradictory control fails before effects.

For each productive STAGE turn, `src/daemon/stage.ts` captures the exact linked lineage's `currentUnacceptedDraftHead` from `src/core/stage-admission.ts` together with the admitted proposal tuples. That head's event id, or `null` when there is no head, is one input to the existing provider projection in `src/core/provider-contract.ts`. Its JSON Schema and runtime parser constrain `supersedesProposalEventId` to that captured value; `src/daemon/stage-prompt.ts` renders the same value and tuples, without deriving another head. Immediately before batch persistence, shared pure admission re-derives the head from current canonical events and rejects a changed identity or lineage. A sole retained fieldless first draft remains decodable as the current head under P6 §11; a new fieldless proposal is inadmissible. No additional draft record, provider contract or automatic recovery decision is introduced.

The shell renders the projected grammar for productive and format-repair turns. General provider-role/tag admission remains owned by `src/core/provider-contract.ts`; `src/core/stage-admission.ts` owns linked draft and complete STAGE batch admission. Prompt prose, parser and daemon effect code consume those decisions and never supply a competing supersession rule.

### 4.4 Required-input admission

Input admission is derived from the same canonical interaction function.

```text
PROCESSING
  -> reject all input

OPEN
  + requestEventId == null
  -> accept ordinary free-form continuation

OPEN / current R3 finding F
  + explicit Request correction proposal, requestEventId == F.eventId
  -> accept productive finding-bound input; admit only F's upstream proposal tuple

REQUIRED_INPUT(Q)
  + requestEventId == Q
  -> accept exactly once

REQUIRED_INPUT(Q)
  + null / other Q / already-resolved Q
  -> reject

CLOSED
  -> reject
```

Ordinary accepted input resolves one exact required question or continues OPEN discussion. The existing Readiness finding presents **Request correction proposal**, submitting productive input referencing that current R3 `STAGE_OUTCOME_PROPOSED` event id; ordinary chat uses null and cannot admit upstream proposal output. Separate coordinator-owned §11.2 consent names the proposal and is co-committed with its adoption intent, answering no question and scheduling no provider turn. All consumers use the one P6 §10 event-kind/causal classification; feedback verifies lawful historical proposals without treating them as actionable heads.

### 4.5 Monotonic reached history

Reached history is derived, not separately persisted.

The existing browser-safe pure reached-history owner consumes canonical `WorkItem`, `Run[]`, relevant `RunEvent[]`, admitted `Approval[]`, signed execution entry evidence and admitted review events, and returns the reached `WorkStage` set.

The derivation uses evidence of actual entry:

- IDEA is always reached;
- current non-terminal stage is reached;
- every STAGE/EXECUTION Run proves its Run stage was reached;
- each current WorkItemDecision proves its human-selected destination was reached; retained accepted `STAGE_COMPLETED` and P6 §10 STAGE_ENTRY_RECORDED prove historical reach under their original encodings;
- R3 `READY_FOR_SIGNOFF` proves AWAITING_SIGNOFF was reached;
- admitted same-WorkItem Approval history, materialized signed execution tasks or an EXECUTION Run prove AWAITING_SIGNOFF and EXECUTION were reached (P6 §17 atomic sign-off); unavailable historical task bytes do not erase that entry evidence or establish current task membership;
- current AWAITING_ACCEPTANCE and durable admitted QA OPENED events belonging to an exact admitted same-WorkItem Approval prove Acceptance reach; historical pre-feature COMPLETE never proves Acceptance reach;
- current COMPLETE proves COMPLETE, while prior-stage reach remains evidence-derived so an R1-terminal investigation/audit does not falsely appear to have traversed R2..EXECUTION.

A lifecycle `ArtifactRef` **does not prove stage entry**. Repository-native deterministic lifecycle Markdown may exist as a rediscovered draft before its owner stage is reached. Treating that material fact as reach evidence would fabricate lifecycle history.

The function never infers historical reach solely from current-stage ordinal or repository material existence.

`workflowStepState(...)` becomes:

```text
selected == current        -> CURRENT
reached has selected       -> HISTORICAL
otherwise                  -> UNREACHED
```

### 4.6 Current attention and action ownership

`src/core/lifecycle.ts` derives exactly one `CurrentAttention` from the closed categories in `GW-DOC-WORKBENCH-UX-V2 §21.9`. It does not persist another status.

The precedence is exact and exhaustive; downstream code cannot append a feature-local category or resolve ties differently.

Historical selection may choose what detail is displayed, but it never changes the derived current attention owner, recovery route or mutation eligibility.

Execution current ownership is derived before historical selection:

1. current blocked task;
2. current RUNNING task/active task Run;
3. next eligible/current task;
4. no current owner when execution is terminal/has no eligible task.

Historical explicit selection is inspection detail only and is never an `ExecutionOwner` candidate.

### 4.7 Canonical action-admission matrix

The daemon is authoritative for mutation admission. The browser uses the same pure core predicates where the relevant canonical inputs are already loaded so it can avoid offering predictably invalid actions; server rejection remains mandatory for stale/concurrent clients.

| Action | Required current condition | State effect |
|---|---|---|
| Start Research | IDEA / ACTIVE; exact source/decision identity and concrete custody; observation coherent | explicit IDEA -> R1 receipt, then one entitled STAGE Run or pending-entry diagnostic |
| Internal next stage | exact current marked human decision under P6 §§11–12/18 | automatic initial STAGE turn after effect settlement; no routine Start |
| Retry failed current-stage Run | Exact linked Retry under P6 §18 | linked same-stage Run / PROCESSING; retain predecessor evidence; show actual refusal without substitution |
| Start new attempt after terminal recovery | Exact independent terminal-attempt Start under P6 §18 | One deliberately selected and confirmed new-attempt command at the recovery owner; preserve history |
| Internal continuation | exact linked admission under P6 §18 | automatic linked Run; retain draft/question/unsent input; explicit recovery only on genuine failure |
| Send free-form continuation | P6 §§10/18 OPEN, including unaccepted draft | append input, same stage / PROCESSING; exact recovery if refused |
| Answer required input | P6 §§10/18 exact unanswered question, including draft | append bound input; stale question remains evidence |
| Cancel STAGE Run | P6 §11 exact current Run, no unsettled durable intent | settle unaccepted draft, terminal CANCELLED; same stage |
| Advance stage | P6 §11.1 exact reviewed output/outcome/current identity | durable human decision, exact publication, then one destination Run or pending-entry diagnostic; no model verdict gate |
| Return to reached owner | P6 §11.1 exact current owner/target | preserve history, invalidate affected proof, then one selected earlier-stage Run or pending-entry diagnostic before sign-off |
| Discard draft | P6 §11 exact unaccepted head, no durable intent | close draft; retain dialogue/owner |
| Save Work request/source | pre-signoff/AWAITING_SIGNOFF; exact hash and P6 §18 no-active or settled authoring fence | retain selected phase, invalidate affected proof; no phase Run entry |
| Save lifecycle document | reached editable R1/R2/DESIGN/PLAN owner; exact hash and P6 §18 no-active or settled authoring fence | retain selected phase and invalidate affected proof; no Run entry |
| Retry pending stage entry | selected phase / ACTIVE; marked current human receipt with no consuming Run and actual preparation prerequisite resolved | one same-phase Run, or exact diagnostic without a phase/status change |
| Sign off | AWAITING_SIGNOFF / ACTIVE; exact displayed package still current; no competing mutation | EXECUTION / ACTIVE + Approval/tasks |
| Reconcile stale material authority | exact current pre-signoff, signoff, idle execution or Acceptance authority observation and identity under GW-DOC-CANONICAL-CONTRACTS §18 | record current diagnostic or pause signed delivery; only human Return selects an earlier authoring owner |
| Reconcile stale Acceptance source | current Acceptance / ACTIVE or BLOCKED; pure source recovery decision and exact Approval/sequence, semantic source drift rechecked; no competing mutation | existing source reconciliation command under P6 §38.3; retain signed pause and expose human Return, with no invalid source adoption |
| Resume execution | exact current selected task and positive GW-DOC-CANONICAL-CONTRACTS §18 RESUME observation | invoke task-local Resume; reobserve current task and aggregate |
| Return to planning after exhaustion | exact current selected task and positive GW-DOC-CANONICAL-CONTRACTS §18 RETURN_EXHAUSTED observation | show the signed concern; explicit human Return selects PLAN under `GW-DOC-WORK-LIFECYCLE` |
| Automatic signed task admission | P6 §17/23 exact current Approval, task eligibility/dependencies and capacity | exact task RUNNING + BUILDER Run; no browser Start |
| Archive/restore | exact admission under GW-DOC-CANONICAL-CONTRACTS §34.3 | archive projection only; lifecycle unchanged |
| Automatic QA settlement | P6 §38 exact current unheld round and signed proof | VERIFIED + COMPLETE atomically, or exact hold/correction/signed pause |
| QA Resume | exact current held Approval/round/hold/sequence, proved resolved prerequisite | VERIFICATION_RESUMED + ACTIVE; automatic settlement |
| Reanalysis | exact classified current no-op/irrecoverable proof or upstream defect | show signed concern; human Return selects an earlier authoring phase under `GW-DOC-WORK-LIFECYCLE` |
| Prepare test copy | exact permitted candidate inspection under P6 §38 | isolated replay copy; no state change |

A selected historical material item never satisfies a current-action precondition merely because it contains an old control. Action ownership always resolves from the current canonical WorkItem/Run/task/proposal/input facts.

### 4.8 Closed workflow-state decision algebra

The complete derived workflow-state vocabulary is:

```ts
type ReachState =
  | "CURRENT"
  | "REACHED_HISTORICAL"
  | "UNREACHED";

type StageRunInteraction =
  | { readonly tag: "PROCESSING" }
  | { readonly tag: "OPEN" }
  | { readonly tag: "REQUIRED_INPUT"; readonly requestEventId: RunEventId }
  | { readonly tag: "CLOSED" };

type ProposalDecision =
  | { readonly tag: "NONE" }
  | { readonly tag: "PENDING"; readonly proposalEventId: RunEventId }
  | { readonly tag: "ADOPTION_IN_PROGRESS"; readonly proposalEventId: RunEventId };

type MaterialCurrentness =
  | { readonly tag: "CURRENT" }
  | {
      readonly tag: "STALE";
      readonly owner: "R1" | "R2" | "DESIGN" | "PLAN" | "R3";
    };

type MaterialPresentationState =
  | { readonly tag: "DRAFT" }
  | { readonly tag: "UPDATED_VALIDATION_REQUIRED" }
  | { readonly tag: "CURRENT" }
  | {
      readonly tag: "STALE";
      readonly owner: "R1" | "R2" | "DESIGN" | "PLAN" | "R3";
    }
  | { readonly tag: "HISTORICAL" }
  | { readonly tag: "SIGNED_LOCKED" };

type ExecutionOwner =
  | { readonly tag: "NONE" }
  | { readonly tag: "CURRENT_TASK"; readonly taskId: ExecutionTaskId }
  | { readonly tag: "BLOCKED_TASK"; readonly taskId: ExecutionTaskId };

type ValidationBoundary =
  | { readonly tag: "NONE" }
  | { readonly tag: "PASSED_THROUGH"; readonly stage: ValidationStage }
  | {
      readonly tag: "FAILED_AT";
      readonly stage: ValidationStage;
      readonly classification:
        Extract<RunEventPayload, { readonly tag: "VALIDATION_FAILED" }>["classification"];
    }
  | { readonly tag: "COMPLETE" };

type RecoveryDisposition =
  | { readonly tag: "NONE" }
  | { readonly tag: "RETRY_CURRENT_STAGE" }
  | { readonly tag: "START_NEW_STAGE_ATTEMPT" }
  | { readonly tag: "RESUME_CURRENT_OWNER" }
  | { readonly tag: "RECONCILE_AUTHORITY" };

type ObservationCoherence = "COHERENT" | "CONVERGING";

type CurrentAttentionTag =
  | "CONVERGING"
  | "MUTATION_CONFLICT"
  | "REQUIRED_INPUT"
  | "PROPOSAL_DECISION"
  | "PROPOSAL_ADOPTION"
  | "BLOCKER"
  | "RECOVERY"
  | "STALE_AUTHORITY"
  | "PROCESSING"
  | "ACTIONABLE"
  | "ORDINARY";

type RailMarker =
  | "READY"
  | "PROCESSING"
  | "ACTION_REQUIRED"
  | "BLOCKED"
  | "STALE"
  | "COMPLETE";
```

The concrete unions may carry canonical ids needed to identify their owner, but they may not add another semantic variant. Human-readable/currentness reasons come from the existing typed canonical diagnostic/classification that caused the decision; the derived union does not duplicate that reason as an untyped string.

No `WorkflowState` aggregate is introduced. Callers obtain the particular pure decisions they need from canonical values. `MaterialPresentationState` is likewise a pure display decision over current ArtifactRef/conformance/reach/Approval facts; it is not a persisted document-status model or HTTP DTO. The proposal head/intent remains an orthogonal material/effect projection; Git state remains orthogonal. A convenience input parameter object inside one pure function is not a semantic state owner and must not be persisted/transported/exported as a parallel domain model.

Malformed or contradictory canonical histories do not produce a guessed variant. The deriving function throws/rejects or returns the existing typed canonical-state error at the owning boundary; command admission fails closed.

`ObservationCoherence` is also closed: it is `CONVERGING` only when already-loaded canonical facts expose a controlling reaction not yet reflected by its dependent owner (for example, the independently read STAGE Run status and unresolved input request disagree, STAGE completion or block has not yet settled in the Run/WorkItem observation, or execution Run terminalization precedes the task/WorkItem reaction). Otherwise those canonical facts are `COHERENT`. The browser checks coherence before deriving STAGE interaction or proposal decisions. Query-pending/refetch state or an actual invalid-history observation error suppresses mutations without synthesizing a semantic state or relaxing strict command-side derivation; report the actual observation error in its owning workspace.

QA-specific decisions derive in the existing pure lifecycle owner from canonical review events, Approval/task/Run and current member/round proof. No exported WorkflowState aggregate or browser-owned status. Apply P3 §14.8A/21.9: automatic pending/queued -> PROCESSING; held proof -> BLOCKER; stale authority -> STALE_AUTHORITY; correction uses ExecutionOwner. Coherence covers OPENED/REVIEW_STARTED/REVIEW_COMPLETED/VERIFICATION_HELD/VERIFICATION_RESUMED/VERIFIED and retained ACCEPT versus dependent WorkItem/task/Run facts.

#### QA action decision

Reuse the existing pure AcceptanceDecision owner; replace obsolete current manual finding/acceptance variants:

```ts
type AcceptanceDecision =
  | { readonly tag: "NONE" }
  | { readonly tag: "RECONCILE_AUTHORITY" }
  | { readonly tag: "RECONCILE_SOURCE" }
  | { readonly tag: "REANALYSE_PROOF_UNAVAILABLE" }
  | { readonly tag: "REANALYSE_NO_OP"; readonly findingIds: readonly CandidateReviewEventId[] }
  | { readonly tag: "PROCESSING" }
  | { readonly tag: "QUEUED"; readonly submissionId: CandidateReviewEventId }
  | { readonly tag: "HELD"; readonly roundEventId: CandidateReviewEventId; readonly holdEventId: CandidateReviewEventId };
```

Derive only from coherent current owner, stream and typed proof; stale source/material precedes proof hold. HELD derives from exact unresolved VERIFICATION_HELD, consumed only by its exact VERIFICATION_RESUMED; bind command to Approval/round/hold/sequence and actual resolved prerequisite. A typed unavailable proof observation before hold settlement is not proof of a recorded hold or a task failure; suppress unsafe actions until convergence. Reconciliation and reanalysis expose the signed pause or concern; only a separate human Return chooses an authoring phase. NONE for noncurrent owner; historical selection cannot exercise current action. The UI consumes the existing pure decision, never derives admission from strings or labels. No additional persisted/transport state.

### 4.9 Closed lifecycle transition-cause language

Every mutation of `WorkItem.stage/status/outcome` is attributable to exactly one semantic transition cause:

```ts
type WorkItemTransitionCause =
  | { readonly tag: "START_RESEARCH" }
  | { readonly tag: "HUMAN_STAGE_ACCEPTED"; readonly completion: StageCompletion }
  | { readonly tag: "STAGE_RETURN"; readonly owner: UpstreamReturnStage }
  | { readonly tag: "SOURCE_AUTHORITY_CHANGED" }
  | { readonly tag: "LIFECYCLE_ARTIFACT_CHANGED" }
  | { readonly tag: "BLOCK_CURRENT_OWNER" }
  | { readonly tag: "RESUME_CURRENT_OWNER" }
  | { readonly tag: "SIGN_OFF" }
  | { readonly tag: "RECONCILE_AUTHORITY" }
  | {
      readonly tag: "HUMAN_SIGNED_RETURN";
      readonly owner: UpstreamReturnStage;
    }
  | { readonly tag: "EXECUTION_COMPLETED"; readonly outcome: "CANDIDATE_DONE" | "ALREADY_SATISFIED" }
  | { readonly tag: "QA_REVIEW_STARTED" }
  | { readonly tag: "CANDIDATE_VERIFIED" }
  | { readonly tag: "QA_VERIFICATION_HELD" }
  | { readonly tag: "QA_VERIFICATION_RESUMED" };
```

This is an internal pure decision union, not a persisted event stream. Existing canonical RunEvents/commands remain the durable causes/evidence. Shell/daemon code maps an admitted canonical command/event/classification into one cause, then `lifecycle.ts` returns the next lifecycle tuple. An unlisted cause cannot mutate lifecycle state.

Existing specialized transition helpers may remain where they are the minimum clear implementation, but every one is exhaustively traceable to one variant above and no daemon module assigns an alternate lifecycle tuple.

`HUMAN_STAGE_ACCEPTED` and `STAGE_RETURN(owner)` implement P6 §11.1's exact explicit human Advance and Return; the pure transition selects the typed destination or reached earlier owner without inventing artifact changes. Retained `CONFORMANCE_RETURN` and StageEntry causes remain historical evidence; current conformance findings never invoke a phase transition. Same-owner output rejection without fresh material invalidation leaves the current lifecycle tuple and recovery entitlement unchanged; settle the failed Run under existing rules. `LIFECYCLE_ARTIFACT_CHANGED` and `SOURCE_AUTHORITY_CHANGED` invalidate affected proof while retaining the selected phase or signed pause. `RECONCILE_AUTHORITY` reports material drift without choosing an authoring owner. Signed EXECUTION/QA defects pause the signed owner; `HUMAN_SIGNED_RETURN` selects an authoring owner only after exact Approval effect drainage under GW-DOC-CANONICAL-CONTRACTS §11.1/§21. Source-boundary conflicts continue to use the existing source reconciliation path.

`EXECUTION_COMPLETED(CANDIDATE_DONE)` derives AWAITING_ACCEPTANCE/ACTIVE/null with atomic OPENED or REVIEW_COMPLETED; ALREADY_SATISFIED derives COMPLETE only for exact all-no-op proof. `QA_REVIEW_STARTED` derives EXECUTION/ACTIVE/null only with admitted exact queued request and task Run. `CANDIDATE_VERIFIED` derives COMPLETE/COMPLETE/CANDIDATE_DONE only with admitted VERIFIED; retained ACCEPT is historical decoding, not current transition admission. `QA_VERIFICATION_HELD` and `QA_VERIFICATION_RESUMED` derive QA/BLOCKED and QA/ACTIVE respectively only from their exact P6 §38 events. Signed proof loss, no-op challenge or exhausted entitlement pauses the signed owner; `HUMAN_SIGNED_RETURN` then admits the explicit owner choice with Approval retirement and effect drain. Changed source uses SOURCE_AUTHORITY_CHANGED without selecting an authoring owner. Reject unlisted tuples.

### 4.10 Proposal, recovery and execution derivation

`deriveProposalDecision` projects P6 §11 exact current head/phase from admitted linked stage events. Supersession/disposition remove old head; PENDING does not suppress lawful dialogue. Derive stage consent and unsettled effect entitlement from canonical events. ADOPTION_IN_PROGRESS fences competing mutations across restart.

Operator-facing recovery derives from canonical failure/block/currentness history as `RETRY_CURRENT_STAGE | START_NEW_STAGE_ATTEMPT | RESUME_CURRENT_OWNER | RECONCILE_AUTHORITY | NONE`. Current-attention precedence treats `STALE(owner)` as `STALE_AUTHORITY` before generic `RECOVERY`; `RECONCILE_AUTHORITY` remains its action route. Retry, independent terminal-attempt Start and Resume project through `RECOVERY`. FAILED/BLOCKED initially presents linked Retry; CANCELLED presents Start new attempt. Both consume P6 §18 at the same recovery owner; after linked refusal show the actual reason and allow deliberate selection of independent Start, also available by explicit selection before Retry. Use the existing safety confirmation to disclose the exact predecessor and loss of ordinary linked dialogue; only confirmation submits the identity-bound command. Local choice is presentation only, cleared on identity or admission change; revalidate the same canonical recovery predicates at confirmation and ingress. No inferred provider readiness or automatic fallback. Internal linked continuation derives from current material/session and §18 admission; explicit recovery exists only for actual failed admission, not a second state. It does not copy the post-signoff automatic replacement/remediation policy owned by `src/core/execution.ts`. When that execution policy admits automatic work, its coherent current observation projects through PROCESSING; a persisted RUNNING fact alone does not prove live work. P6 §§18/21/23 local recovery or capacity refusal displays the actual prerequisite/waiting at the exact current owner without inventing a blocked state, Cancel/Resume eligibility or historical fallback; after signed delivery pauses, only human Return selects an earlier authoring owner under `GW-DOC-WORK-LIFECYCLE`. A retry counter/entitlement field is not added.

`deriveExecutionOwner` and `deriveValidationBoundary` consume current Approval/tasks/Runs/RunEvents. Bind the task observation to that Approval via P6 §18; pending/error or changed identity cannot supply current mutation eligibility. Historical task inspection uses its independently selected Approval and local observation state, never the current query or a current-action input. The validation boundary is candidate-current: stale pass/fail events from an earlier candidate/Run cannot advance the projection.

### 4.11 Canonical workflow-rail projection

`src/core/lifecycle.ts` is the sole semantic owner of the rail state projection.

Conceptually:

```text
deriveReachedStages(canonical facts)
        +
current WorkItem stage/status/outcome
        +
deriveCurrentAttention(...)
        +
deriveRecoveryDisposition(...)
        +
selected stage (presentation-local only)
        |
        v
deriveWorkflowRail(...)
        |
        v
ten ordered rail items:
  stage
  reach = CURRENT | REACHED_HISTORICAL | UNREACHED
  selected
  marker = current-stage RailMarker | null
```

The ten items always follow the canonical `stageOrder`. Exactly one item is CURRENT for a non-corrupt WorkItem. Only that item may carry a marker.

Marker mapping is exactly the P3 §21.11 law. Historical/unreached cells carry `marker = null`; old Run failures/blockers do not become current markers.

`WorkflowRail.tsx` may translate labels/icons/accessibility text but does not derive reach or marker semantics. `WorkbenchRail` remains domain-blind and receives the already-derived presentation values.

The rail marker remains a pure read-only projection. A direct command is selected separately by the existing canonical stage-command owner and passed to the entitled cell without deriving eligibility from marker, selection or `deriveWorkflowRail`. `WorkflowRail.tsx` adapts that admitted command and the observational inspect handler; `WorkItemWorkspace.tsx` uses its existing mutation factory and the daemon rechecks admission. Command admission and lifecycle policy never consume a rail item/marker.

## 5. Daemon command architecture

### 5.1 Command admission principle

Every workflow mutation follows:

```text
parse canonical command
  -> perform required read-only external inspection
  -> derive admission/transition with core policy
  -> enter SQLite transaction
  -> reload canonical DB state
  -> re-run all DB-decidable admission checks
  -> persist one coherent transition/event set
  -> commit
  -> perform/schedule only the explicitly authorized external continuation
```

No state-changing command relies solely on a pre-`await` state check.

No generic mutation queue/service is introduced. The single daemon uses one process-local per-WorkItem mutation guard for operator commands, held across any asynchronous inspection/filesystem effect and final persistence. A concurrent operator mutation for the same WorkItem is rejected rather than queued. The guard is ephemeral synchronization only: it is not persisted, transported or treated as workflow state.

Inside that guard, SQLite transaction re-checks plus existing expected-hash/durable-intent mechanisms close the final commit boundary. Background provider-turn finalization is not held behind a long-lived guard while OpenCode executes; it uses final transactional compare/recheck so provider completion and Cancel have a deterministic winner.

### 5.2 Start STAGE Run

`startStageRun`:

1. inspects source/context without reconciling/mutating;
2. rejects with an actionable reconciliation-required conflict when the canonical repository source requires reconciliation;
3. resolves context/provider prerequisites;
4. inside the final transaction reloads WorkItem and exact P6 §10 entry/consumption or recovery evidence, proves owner/status and no competing effect;
5. applies IDEA -> R1 only for explicit Start Research; each new selected authoring phase consumes its current marked human receipt for at most one Run;
6. inserts Run and `STAGE_STARTED` atomically with that binding;
7. commits;
8. schedules the provider turn asynchronously.

Concurrent Start commands therefore cannot create two active Runs even though context resolution contains `await` boundaries.

### 5.3 Provider-turn finalization

Provider output is handled as one turn batch.

The daemon:

1. waits for OpenCode turn completion;
2. validates every payload/evidence reference;
3. validates the complete STAGE turn grammar before persisting any provider event;
4. re-inspects current stage context without mutating repository/WorkItem state;
5. derives the complete reaction;
6. enters one transaction;
7. reloads Run/WorkItem and proves the Run has not been cancelled/terminalized and the same turn trigger is still current;
8. appends the entire provider-result batch;
9. appends coordinator-owned conformance/reaction events where required;
10. updates the Run without selecting a WorkItem phase;
11. commits.

A browser never observes a partial provider-result batch.

If cancellation wins the finalization race, the provider result cannot later promote/block/change the cancelled Run or WorkItem.

### 5.4 Human input

`submitRunInput` handles productive STAGE input, including the exact current R3 finding-referenced Request correction proposal; §11.2 repair Accept uses the separate guarded `submitReadinessRepair` command and proposal-publication owner, never this input command.

Inside one transaction it:

1. reloads Run + events;
2. derives current interaction;
3. validates free-form versus exact-required-input admission;
4. appends one `HUMAN_INPUT_RECEIVED`;
5. changes `WAITING_FOR_INPUT -> RUNNING` when answering required input;
6. commits.

It then schedules the provider turn asynchronously and immediately returns the accepted canonical `HUMAN_INPUT_RECEIVED` event.

This makes PROCESSING an observable state of an actual provider turn, not a long-pending HTTP mutation or an inferred consequence of repair consent.

### 5.5 Cancel

Cancel first wins the exact Run settlement transaction, then interrupts and drains its active provider effect under P6 §11/§18.

- if the Run is still active, cancel terminalizes it;
- if provider finalization already terminalized it, Cancel is rejected as no longer admissible and does not overwrite the terminal result;
- post-signoff cancellation additionally performs the existing atomic task/WorkItem block reaction.

### 5.6 Proposal disposition

Consume GW-DOC-CANONICAL-CONTRACTS §§10–12/18 for exact proposal identity, WorkItem-owned human receipt, serialized publication settlement and the entitled destination Run. Reobserve the committed receipt/phase and any technical effect diagnostic; the Run is a consequence of a marked human selection, not another phase command. Separate governance consent remains distinct. No browser-owned consent, publication state, conformance gate or phase replay.

### 5.7 Direct Markdown/source mutations

Source/title/body and lifecycle-artifact Save:

- execute under the per-WorkItem operator-mutation guard;
- consume P6 §18's exact settled-turn, hash and physical-custody admission; historical assistance holds do not become a second human-authoring policy;
- use existing expected-hash compare/write semantics;
- use the P6 §10 request admission, sequence and target fence for progressed changed-byte Save, rechecking the exact current owner immediately before effect;
- read back/hash the exact written bytes;
- persist the exact projection/snapshot and P6 §10 write-custody settlement, then reobserve invalidation at the retained human phase; no new StageEntry or AI wake;
- on uncertain publication or failed post-effect persistence, apply P6 §34.5's exact settlement and typed recovery contract before returning.

Save preserves the selected phase and exposes freshness consequences under `GW-DOC-WORK-LIFECYCLE`; it does not infer a new human command.

All direct source/document/marker mutations consume P6 §§32.3/34.5 at their existing command and feedback owners. A settlement-required response retains the submitted identity, exact target and editor/confirmation context, suppresses repeat mutation and exposes the applicable explicit recovery. Resolve an outstanding Save request from the existing canonical Run histories using shared pure admission/observation; bind its exact id to the §18 scoped settlement command even if its fenced predecessor remains active. No new browser workflow state or inferred request identity; unproved observation disables mutation. Refresh active/archived queue, diagnostics, relevant source/artifact/currentness/selected-WorkItem and readiness observations. Only coherent readback of the exact affected target and lifecycle settlement permits clearing the accepted draft or success navigation; otherwise retain the buffer and actual diagnostic, permit explicit discard/reload and only a newly admitted deliberate edit after recovery. Transport uncertainty is not a refusal; refresh/reconcile before a deliberate new creation or write. No read-side reconciliation or request-level idempotence claim.

### 5.8 Sign-off and resume

Sign-off is the only AWAITING_SIGNOFF -> EXECUTION command and executes under the per-WorkItem operator-mutation guard.

The command computes the exact package read-only, compares the submitted expected hash, and immediately before storing Approval/tasks rechecks that the WorkItem is still AWAITING_SIGNOFF / ACTIVE and the exact package/currentness preconditions still hold.

The distinct `reconcile-authority` command consumes the exact current observation and identity for its matching GW-DOC-CANONICAL-CONTRACTS §§18/34.5/38.3 branch; the Workbench invokes the admitted branch, never infers its cause from text or historical selection. Source-specific Acceptance recovery invokes the existing source reconciliation owner. See the pure decision in §4.8.

Resume never performs source reconciliation implicitly. If source/authority drift prevents safe resume, Resume rejects with the owning reconciliation/blocker reason and leaves canonical state unchanged.

## 6. Observational read architecture

### 6.1 Rule

Every GET/query is side-effect free with respect to SQLite workflow state and repository bytes.

The following current implementation patterns are removed:

- `GET source -> revalidateWorkItemSource() -> applyPlan()`;
- `GET lifecycle-artifacts -> currentFileArtifact() -> storeArtifact()`;
- `GET signoff-package -> revalidate/currentness check -> update WorkItem lifecycle`.

### 6.2 Source inspection versus reconciliation

The existing source pipeline is split conceptually into:

```text
inspect source
  -> current bytes/snapshot + diagnostic/reconciliation plan
  -> NO mutation

explicit ordinary reconcile
  -> reject if an affected WorkItem has an active Run, unresolved custody or operator mutation
  -> apply inspected plan
  -> update WorkItem projection/lifecycle
  -> materialize deterministic lifecycle drafts as needed
```

Productive commands may perform the same inspection as a precondition but must reject when reconciliation is required; they do not silently apply the reconciliation and then report their own command as failed. Full/manual reconciliation cannot apply changes beneath an active Run or unresolved custody. Exact admitted Save settlement is the separate scoped branch of the existing P6 §18 ingress, sharing §10/21 custody and guard decisions, not ordinary reconciliation; it does not reissue Save or admit another authority mutation. For Acceptance, apply the precise bulk/startup/targeted split in P6 §38.3: read-only diagnostics remain available; ordinary bulk/startup/configuration cannot apply the signed return; explicit selected source recovery uses SOURCE_AUTHORITY_CHANGED under exact identity and source-classification recheck.

### 6.3 Lifecycle artifact inspection

`GET lifecycle-artifacts` returns only already-canonical ArtifactRefs whose current repository bytes can be inspected without creating a new ArtifactRef. It may include more than one semantic role/layer identity at the same path; enumeration does not choose the stage's producing output.

`src/core/stage-admission.ts` owns one pure lifecycle-output identity predicate and unique selection over the observed refs: exact WorkItem and authoring-stage role with `authorityLayer = null`. `src/daemon/authority.ts` owns canonical path and current-byte observation; decision settlement rechecks both the pure identity and those effectful facts. The browser consumes the same pure selection for current stage document and Advance target. A `STAGE_DOCUMENT` selection cannot become current by matching role alone; a deliberately selected historical or authority-layer ref remains inspectable under its own identity and cannot satisfy a current action. Ambiguous current outputs fail closed. No additional endpoint, DTO or browser-owned currentness rule is needed.

Changed/new deterministic lifecycle files become canonical through explicit reconcile/save/adopt/stage-output commands, not through the GET.

Historical ArtifactRefs remain available through the ordinary artifact history query.

### 6.4 Sign-off package inspection

`GET signoff-package` is non-mutating.

It may:

- return the exact current sign-off package when currentness is proven; or
- return the existing stable typed stale/precondition error when currentness cannot be proven.

It never performs the upstream lifecycle return.

The stale response carries the exact `UpstreamReturnStage` owner through the canonical P6 HTTP error contract; consumers do not parse the error message to recover workflow meaning.

The Workbench keeps the reached R3/Plan/package material inspectable and exposes explicit reconciliation/current-owner action. Sign-off remains disabled until the package is current.

After an explicit human signed Return following authority reconciliation, reached `AWAITING_SIGNOFF` remains historical. Its renderer distinguishes an actually signed historical Approval (canonical Approval/ExecutionTask facts exist) from an unsigned reached Approval stage (no Approval/tasks exist); the latter is never labelled `Approved`.

## 7. Browser canonical observation

### 7.1 Canonical queries

The browser continues to consume existing canonical values. No `WorkflowObservationDto`, view-model schema or second browser store is introduced.

For a selected WorkItem the Workbench uses:

- the existing single-WorkItem query as the current WorkItem owner, rather than relying only on the queue-list snapshot;
- Run list;
- canonical RunEvents for the relevant Runs;
- lifecycle/historical ArtifactRefs;
- source snapshot/diagnostics;
- ExecutionTasks;
- sign-off package when applicable.

Historical STAGE RunEvents are loaded through their existing canonical per-Run event endpoint as needed to derive reached history. A new aggregate history DTO/endpoint is unnecessary.

### 7.2 Active polling

While any Run for the selected WorkItem is active:

- selected WorkItem query polls every 1000 ms;
- Run list polls every 1000 ms;
- each active RunEvent query polls every 1000 ms;
- current task/artifact/package queries needed by the current step are invalidated/refetched when the controlling Run changes.

Polling remains transport behavior only.

### 7.3 Terminal drain

When a previously active Run is observed terminal:

1. perform one final RunEvent fetch after the last seen sequence;
2. refetch the selected WorkItem;
3. refetch the affected task/artifact/sign-off/source-diagnostic queries;
4. update reached history/current attention from those canonical values;
5. only then expose the resulting next workflow action.

The event query is not disabled merely because the Run list first reported terminal.

### 7.4 Coherence barrier

A pure presentation check suppresses mutation controls while canonical query values show an unobserved reaction.

Examples:

- a committed human phase receipt and selected WorkItem phase are observed before publication or entitled Run settlement;
- an execution Run terminalized but task/WorkItem query has not yet observed its reaction;
- a mutation is pending or a required dependent query is refetching after a controlling transition.

The UI displays a neutral updating/processing state during this short reconciliation window. It does not infer the missing transition locally.

## 8. Workbench presentation architecture

### 8.1 Structural shell and layout ownership

A selected WorkItem has **exactly two persistent upper regions**:

```text
WorkbenchAppShell / existing AppShell.topNav
  one WorkbenchToolbar: global orientation, Project, WorkItem title/actions, account, Settings, theme
WorkbenchWorkItemShell / one LayoutHeader
  ten-stage WorkbenchRail: Inspect + separately admitted direct stage commands
WorkbenchWorkItemShell / primary LayoutContent
  one Document, Dialogue, Review, Implementation, Evidence or terminal-result composition
WorkbenchWorkItemShell / optional Context
  explicit bounded inspector, never an extra persistent header
```

Queue, Installation Settings and Project configuration share `WorkbenchAppShell` without WorkItem title/rail. The WorkItem identity/action subtree renders **inside** the existing toolbar's current-destination slot; there is no `WorkbenchWorkItemShell.identity` prop, extra title row, generic current-status band or supplemental toolbar. Canonical currentness/attention changes content and enabled actions, not shell topology. Context is the only optional wide trailing region or constrained overlay.

### 8.2 Toolbar identity/actions and WorkItem owner handoff

`app.tsx` alone mounts `WorkbenchToolbar` and sets `workItemSlotActive` only for the selected WorkItem. W-01 exports `WORK_ITEM_TOOLBAR_SLOT_ID = "order-workitem-toolbar-slot"`; the toolbar renders one stable target **inside its existing current-destination item**, instead of the ordinary label, and no target for other destinations.

`WorkItemWorkspace.tsx` retains title and inline Edit/Save/Cancel state, source-SHA/dirty/pending/conflict feedback, WorkItem kind, Context toggle, Archive/Restore and confirmation handlers. `WorkItemIdentityRow` remains a thin state-free adapter into `WorkbenchIdentity`; its identity/utilities children render in that toolbar target. W-02 portals the existing subtree after commit and clears it on route unmount. A missing target blocks integration rather than allowing a second row. Preserve title editor focus/draft through ordinary observation refresh. W-01 releases toolbar/shell interfaces to W-02, then transfers `app.tsx` to S-05/d.

Desktop order is product/queue → Project/switch/Configure Project → WorkItem title/editor → Context/Archive → OpenCode → Installation Settings → theme. `WorkbenchIdentity` owns compact inline WorkItem identity/action *presentation*, not a second band or domain mutation. At constrained widths, lower-priority global utilities use the existing overflow composition; title editing, current entitled action and Context close remain accessible. No second AppShell, breakpoint, font scale or shadow title state.

### 8.3 Workflow rail: inspection and direct commands

`WorkbenchRail` is a domain-blind **ten-cell** ordered stage navigation/action primitive. Wide geometry:

```css
grid-template-columns: repeat(10, minmax(0, 1fr));
```

Each stage has an independent **Inspect [stage]** target; an optional separately admitted direct command uses a **sibling interactive target**, never a nested button or mutation on inspection/marker selection. The primitive owns stable item geometry, horizontal scrolling, focus/keyboard mechanics, accessible labels and distinction between marker, inspect and command. `WorkflowRail.tsx` maps stage labels/currentness and the selected admitted command; it never decides eligibility.

`WorkItemWorkspace.tsx` consumes the existing canonical stage-admission decision and exact mutation factory. Dirty/pending/coherence/confirmation guards may only suppress an admitted command, not infer another. The handler dispatches one admitted effect and daemon admission rechecks authority. At IDEA **Start Research** appears in the Research cell while Work request remains CURRENT, with inspection observational. Retry/Resume/Reconcile belong to the exact current entitled stage. Proposal acceptance, required input, Approval sign-off, source/Git edits, task-specific commands and QA settlement stay with their primary interaction owners. When a direct stage command moves into the rail, its duplicate generic Start/ready banner disappears.

The 44–56px baseline rail height must accommodate readable stage/command labels and two independently accessible sibling targets when present. Medium/narrow rails retain predictable width through horizontal overflow, not multiple rows; no hidden Inspect, technical-xs action text or CSS-based command suppression may manufacture density.

### 8.4 Interaction-class composition boundary

There is **no generic workflow-step frame** in the target architecture.

`WorkflowStepFrame`, `WorkflowStepSummary`, `WorkflowStepIndex` and the generic `PrimaryMaterialFrame` composition are superseded responsibilities and must be absent from production. They are not narrowed compatibility owners.

Canonical workflow state first selects exactly one primary interaction class — Document, Dialogue, Review, Evidence, Implementation master/detail, Terminal result, or a specifically authorized empty/pending state — and the owning screen composes that class directly. A current-attention region exists only when that interaction class and canonical state have one genuine operator-attention owner.

The workflow rail already supplies lifecycle orientation. Stage name, lifecycle status, material status, purpose text and action availability therefore may not be serialized into a generic top band. Canonical state is input to composition selection and human-facing copy; it is not itself a UI layout.

Historical inspection may coexist with one concise return-to-current-work affordance when another current task owns attention. That affordance communicates the human consequence/action (for example, “Approval needs your review” → “Return to Approval”), not a tuple of internal workflow labels/statuses.

### 8.5 Pre-signoff document/dialogue steps

Research/Requirements/Design/Plan use no persistent step-local side rail and no generic workflow-material selector.

Each selected/current canonical state resolves directly to one primary composition:

- current governed material -> Document;
- current or selected Run -> Dialogue;
- pending draft -> current Dialogue with accessible draft/decision region;
- explicit evidence inspection -> Evidence;
- explicit supporting-document inspection -> the selected read-only Document with a bounded return affordance;
- unreached/ready-without-material -> the specifically authorized State presentation.

Attempts, upstream documents and evidence remain subordinate to the owning interaction and are exposed only through the interaction-specific resource/timeline/action treatment defined by DESIGN. They are not flattened into one heterogeneous “workflow material” selector.

Adding another attempt or upstream document may change subordinate content only. It may not insert another persistent top band, selector rail, generic disclosure lane or outer wrapper before the primary task.

A current document is primary without a duplicate generic stage/document heading. Document status/action may be composed in the Document's own section/header treatment. Technical identity remains Context/Evidence-owned.

### 8.6 Readiness

Readiness is one direct Review-class primary composition.

Its stable primary hierarchy is:

```text
readiness verdict/currentness
findings / exact return owner when applicable
supporting package/evidence/history access
```

The typed R3 outcome drives the human verdict but the raw outcome enum is not ordinary UI copy.

The complete R3 Markdown document is **not** embedded wholesale under a “Findings” region. Readiness maps the canonical verdict, findings/return-owner content and supporting package/history into their declared Review regions so headings/verdicts are not duplicated.

Readiness has no generic material selector and is never wrapped by a generic workflow frame or outer attention surface.

When an exact REQUIRED_INPUT interaction is current, Dialogue becomes the current primary interaction for that turn; it replaces Review for the interaction rather than being nested inside Review.

### 8.7 Approval
### 8.7 Approval

Approval is one coherent Review surface.

Default wide composition is:

```text
package currentness/readiness
signed task table/list
governed document access
approver + Sign off exact package
collapsed/on-demand technical identity
```

Approval does not use a generic persistent package/document/task navigation rail.

Approval remains Review-class for every signed task/material count. Large collections are rendered as `WorkbenchTable`/scan-efficient rows inside the substantive Review body; task/material count never activates `WorkbenchMasterDetail` or another persistent column.

Package/source/baseline hashes and commit identity remain collapsed technical detail or explicit Context; they do not occupy the default primary top hierarchy.

### 8.8 Implementation

Implementation alone uses the default persistent operational master/detail split.

Wide:

```text
fixed task/attempt master | minmax(0, 1fr) detail
```

The master uses one fixed Workbench width token for the entire Implementation workspace. Task count, task state, attempt count and badges do not alter that width.

The master contains task scanning and subordinate attempt selection. The detail owns objective/scope, current action/blocker, selected Run, validation, chronology and evidence/resources.

Before validation evidence exists, the detail shows a compact validation state such as “Not started” rather than an eight-row V0–V7 table of identical “Not recorded” values. Once validation evidence exists, recorded/current validation stages are scan-visible and the complete matrix remains inspectable without overtaking the current task/action.

On medium/narrow widths the `WorkbenchMasterDetail` master is a temporary Astryx `Drawer` from the inline start edge with `hasScrim={false}`, caller-owned open state and a visible close action; the detail remains the primary canvas behind it. It never switches to an alternate stacked master/detail topology.

Historical task/attempt selection never displaces the independently derived current-attention owner.

### 8.8A QA / Verification

`WorkItemWorkspace` maps current or selected AWAITING_ACCEPTANCE to one direct WorkbenchReview using existing ReviewVerdict, ReviewSection, Facts, ResourceList/Row and decision region. AcceptanceWorkspace owns only current/historical proof projection and exact hold/recovery binding. Remove normal report/submit/retest/accept forms; retain historical findings and evidence read-only. Existing pure lifecycle decisions govern current QA; pending or queued proof is processing, genuine held prerequisite exposes its exact Resume/recovery, correction returns attention to Execution. No nested Review, extra rail or new UI state authority. Evidence/Document replace the primary composition with explicit return. TerminalResult renders VERIFIED, retained ACCEPT or original no-code/legacy provenance without fabricated acceptance. P6 §38 and P3 §14.8A own the contract.

#### 8.8A.1 Selection and component contract

Use the existing closed WorkbenchReview title/description/verdict/sections/decisions API. Each named DESIGN section uses WorkbenchReviewSection id/title/content; ordered repeated items use WorkbenchResourceList over WorkbenchResourceRow id/label/detail/meta/action, with Status and WorkbenchAction in the authorized item slots. No new primitive prop, route-sized peer index or feature CSS topology. Select candidate task and finding by canonical identities in the owning content collection; use the existing workspace selected-material owner for exact Approval/round, Document/Evidence/Implementation navigation and return. Selected finding detail is a same-Review content substitution within its Findings section; do not instantiate another primary Review. Keep current owner action independently reachable; if selected material is historical, the only decision-region action is the P3 §14.8A.1 return navigation (current review, current step, or final result), not a hidden current-candidate mutation.

Only an admitted explicit reanalysis decision uses the existing WorkbenchTaskPanel/Form for its reason and human identity. Exact hold Resume and stale/source recovery use the existing action and safety-confirmation owners when required. Preserve current identity, pending/refusal feedback, historical inspection and focus under the shared interaction law; reobserve after settlement. No routine human QA form, automatic retry or browser-owned QA decision.

At every width the same ordered Review sections and decision region remain in one canvas. Narrow wraps fields/resources within primitive layout; no master/detail or feature-local responsive hook. Context is the existing dock/drawer only. Use the same semantic tokens in all themes; no new CSS state palette.

### 8.9 Context

Context is closed by default.

The WorkItem-level Context control is a true toggle with `aria-expanded` semantics. The open inspector/drawer also exposes a visible explicit close action.

At wide width Context uses one fixed bounded context-width token. Opening/closing Context is the only state-driven addition/removal of this trailing column.

Medium/narrow use the `WorkbenchContextPanel` Astryx `Drawer` overlay from the inline end edge and do not compress the primary canvas.

Canonical diagnostics never auto-open or auto-close Context.

### 8.10 Responsive class ownership

Workbench responsive classes have one technical owner and one breakpoint set:

```text
wide   >= 1280px
medium 800px .. 1279px
narrow < 800px
```

The React layout hook and Workbench CSS use these same thresholds. A second Workbench breakpoint such as 1000px is not allowed to independently change the same structural regions.

The responsive class may change the representation of secondary selectors/master/Context, but it does not change semantic ownership, current attention, selected material or unsaved state.

At narrow width, application-global toolbar utilities use one compact/overflow composition rather than wrapping account, Settings and theme controls into multiple competing rows. Theme/account detail may move behind a compact utility control; the current WorkItem identity and current workflow action remain visually prior.

### 8.11 CSS/layout hygiene

Each structural Workbench selector has one live declaration owner outside intentionally scoped media overrides.

Superseded duplicate base declarations and unused layout systems are removed rather than left as latent alternatives. In particular, an abandoned Implementation master/detail CSS system and a generic side-index system may not coexist as competing layout authorities.

Permanent architecture fitness treats duplicate base structural selectors and production CSS classes with no production consumer as review failures when they represent obsolete Workbench layout systems.


### 8.12 Closed Workbench screen-construction primitive vocabulary

The Workbench vocabulary is closed for **Order-owned screen structure, recurring interaction mechanics and visual semantics**. Feature/service modules map canonical state and domain content into this vocabulary; they do not create competing shell, navigation, selection, form, dialogue, review, master/detail, Context, notice, timeline, overlay or confirmation mechanics directly from Astryx, raw HTML/CSS or feature-local styling.

This closure is intentionally not a wrapper around every leaf widget. Complete coverage has three layers:

1. **Structural/interaction primitives** own application/work-item topology, interaction-class mechanics, responsive ownership, overlays and action/state behavior.
2. **Semantic composition components** own recurring information anatomy inside those interaction classes: bounded sections, facts, review verdict/sections, document composition, resource collections and terminal-result composition. These components are deliberately smaller than a screen and deliberately more semantic than raw layout.
3. **Approved foundation leaves / specialized renderers** render content inside those owned compositions only under §8.19. They cannot establish another Workbench grammar.

A feature renderer may project domain data into these layers, but it may not invent a recurring information grouping, section anatomy, collection grammar, review hierarchy or responsive composition in feature-local JSX/CSS. A structural slot typed as arbitrary content is legal only at an explicitly leaf-level content boundary; it is not a license to delegate the component hierarchy back to the feature.

The canonical Workbench primitive-responsibility vocabulary is:

The table defines **canonical target responsibilities and semantic APIs**, independent of release/campaign migration state or current implementation bytes. A responsibility is instantiated as a production module only when an authorized current DESIGN has a consumer for it; no speculative component file is required merely because the responsibility is part of the closed vocabulary. Current implementation remains evidence only.

| Primitive | Sole Order-owned responsibility | Deliberately absent flexibility |
|---|---|---|
| `WorkbenchAppShell` | the one application-global topology over one Astryx `AppShell`; mounted once at the application root and owns the global toolbar plus exactly one current destination slot | no WorkItem-specific identity/rail/context logic; no SideNav merely because AppShell supports it; no arbitrary caller shell geometry; no domain/query logic |
| `WorkbenchWorkItemShell` | selected-WorkItem structural composition beneath the application toolbar: ten-stage rail, primary material and optional Context | no `identity` prop, second row/AppShell, feature sidebar, caller breakpoint/width or domain policy |
| `WorkbenchToolbar` | global orientation/Project/utility composition plus one named WorkItem-only current-destination title/action target | no arbitrary slots, independent title state, second row, workflow policy or specialist editor/search |
| `WorkbenchUtilityLink` | compact toolbar navigation affordance over Astryx `Link`, with primary label + optional secondary state for destinations such as Settings/account management | navigation only; no command mutation semantics; no feature-owned button chrome or popover/drawer geometry |
| `WorkbenchIdentity` | compact WorkItem title/kind, inline title editor/feedback and Context/Archive utility grouping inside toolbar target | no standalone identity band, separate navigation column, duplicate title or mutation policy |
| `WorkbenchRail` | stable ten-cell stage inspection with optional direct-command sibling, focus/keyboard behavior and constrained-width scrolling | no eligibility/recovery decisions, nested buttons, action-on-inspection, status-derived width or wrapped extra row |
| `WorkbenchSurface` | one primary material region plus an optional genuine current-attention region | no selector/material-navigation slot; no persistent side/master slot; no generic heading/top-content slot; no caller responsive topology choice |
| `WorkbenchAttention` | one human-facing condition that presently requires operator awareness/action: headline, optional explanation/feedback, and at most one current action region | no `Current attention:` taxonomy prefix; no generic stage purpose; no workflow/material status tuple or badge stack; no lifecycle/current-attention derivation; no competing action owner |
| `WorkbenchSectionHeader` | heading/description/local-action atom with explicit semantic heading level from owning screen (existing consumers retain their default) | no duplicate page title, guessed hierarchy, independent section boundary or feature-local type scale |
| `WorkbenchSection` | one bounded semantic content section: optional heading/description/local action plus one leaf-content region, with canonical section spacing/boundary behavior | no arbitrary panel variants, caller geometry, nested section system or competing primary-action owner |
| `WorkbenchFacts` | compact structured label/value facts whose visibility/classification has already been decided by P3/DESIGN; owns shared fact rhythm, wrapping and emphasis rules | no domain derivation, no technical-detail promotion, no arbitrary card chrome, no use as a substitute for Context/Evidence |
| `WorkbenchDocument` | complete Document-class composition: document identity/currentness/action, exactly one governed document/editor content owner, and an optional specifically named same-task details disclosure after the primary content | no generic workflow summary/material selector; no always-open metadata/facts slab before content; no second outer document heading; no technical-inspection lane; no caller-defined side layout; editor controls remain owned by the specialist editor |
| `WorkbenchResult` | complete Terminal-result composition: product-facing outcome/status, optional summary, ordered semantic sections/resources and permitted result action | no synthetic attention wrapper, generic container-taxonomy headings, internal enum/event identity or caller-defined result topology |
| `WorkbenchSelector` | bounded subordinate single-selection only where the owning interaction DESIGN explicitly requires peer selection; uses Astryx `Selector` with the declared secondary/adaptive treatment | no generic workflow-material/history role; no Review currentness/navigation role; no stage-orientation role; no speculative consumer; item count never changes surrounding topology; every production consumer is allowlisted by the renderer matrix |
| `WorkbenchDialogue` | transcript scrolling, one bounded supporting-activity region, anchored composer region, focus/keyboard continuity and empty/pending slots | no generic header/technical-detail slots; no Run/RunEvent/query ownership; no input-admission policy |
| `WorkbenchReview` | Review-class outer composition over one `WorkbenchReviewVerdict`, optional concise summary, an ordered set of `WorkbenchReviewSection` children and one decision region | no arbitrary `body` escape slot; no selector/material-navigation slot; no attention slot; no technical-details slot; no generic persistent navigation column |
| `WorkbenchReviewVerdict` | dominant human review verdict/currentness presentation with one semantic tone, label and optional explanation/currentness detail | no raw lifecycle/result enum rendering, no document body, no package/history collection and no decision action |
| `WorkbenchReviewSection` | one named Review-body responsibility such as findings, rationale, governed proposal content, supporting package or evidence access; owns section hierarchy and spacing | no whole-review topology, no duplicate verdict/summary, no generic technical-inspection content, no feature-local card grammar |
| `WorkbenchMasterDetail` | the one legal operational master/detail topology: fixed docked master on wide; medium/narrow master uses Astryx `Drawer side="start" hasScrim={false}` with visible close/focus return while detail remains primary | no caller master width/presentation choice; no collection-count activation; no stacked alternative |
| `WorkbenchContextPanel` | the one selected-WorkItem technical-inspection/secondary-context region: selected document/Run/proposal/approval/task/execution identity is projected here with explicit close; wide mode is a docked `LayoutPanel`-class region, constrained mode is an Astryx `Drawer` with caller-owned open state/focus return | no current-action/blocker ownership; no auto-open; no feature-local technical accordion substitute; no Drawer when content is meant to reflow wide layout; no independent responsive/sidebar behavior |
| `WorkbenchTaskPanel` | one bounded operator Form/configuration task over Astryx `Dialog` with fixed `purpose="form"` and mandatory **header → scrollable body → footer** anatomy. Header owns title/purpose/dismissal, body owns fields/supporting task content/feedback, footer owns Cancel + the one primary task command. Foundation owns focus/dismissal/elevation mechanics | no Drawer fallback; no caller-selected Dialog purpose; no action buttons rendered as arbitrary body children; no generic Technical-details disclosure in the body; no persistent navigation/arbitrary width/breakpoint/Context substitution/nested modal stack; a future full-height side task requires DESIGN |
| `WorkbenchSettingsLayout` | one configuration navigation/content primitive used by either Installation Settings or Project configuration, never both at once; retains primitive-owned wide/constrained geometry, boundedContent scrolling/padding | no second sidebar, Project/domain/query ownership or caller-defined layout geometry |
| `WorkbenchForm` | consistent non-modal field stack, form spacing, feedback and action alignment; for the explicitly DESIGN-admitted configuration peer editor, owns one bounded local resource-selection region and primary editor/field stack, their responsive composition, repeated editable field-row geometry and one action/feedback region; when composed inside `WorkbenchTaskPanel`, fields/feedback are supplied to the body and TaskPanel remains the sole modal footer/action-region owner | no caller-defined grid/sidebar/breakpoint/scroll geometry, arbitrary structural peer JSX or category/skill/assignment semantics; no validation/admission policy; no second modal action row; no technical-inspection ownership |
| `WorkbenchField` | low-level field shell only for native/custom/third-party controls that do not already own Astryx field semantics; delegates label/description/status wiring to Astryx `Field` | no wrapping of Astryx `TextInput`/`TextArea`/`Selector`/`Typeahead` or another field-owning Astryx control; no domain validation; no arbitrary feature control styling |
| `WorkbenchStatus` | semantic neutral/info/success/warning/danger state using readable text first, optional Astryx `StatusDot`, and `Badge` only for exceptional/actionable states where added emphasis is justified | no badge for ordinary healthy/common state or metadata; no clickable badge; no domain-state derivation; no raw color selection |
| `WorkbenchNotice` | persistent inline/page/section feedback over Astryx `Banner`; status text remains explicit and async announcement is owned exactly once by the transition/notice boundary | no stacked duplicate banners; no auto-dismissing workflow-critical feedback; no color/icon-only meaning; no duplicate live announcement; no arbitrary color |
| `WorkbenchState` family | empty/loading/error/pending whole-region presentation inside an owning composition | no lifecycle-state derivation; no persistent layout ownership |
| `WorkbenchTable` | Astryx `Table`-backed uniform row/column grammar with compact/balanced density selected by the owning interaction, dividers, stable row identity, selection/focus and overflow behavior; only required table capabilities/plugins are enabled | no heterogeneous content forced into columns; no plugin accumulation; no domain columns; no dashboard/card substitution |
| `WorkbenchTimeline` | one flat compact chronological List/ListItem grammar, persistent named identity and selection-control header, in-flow group labels, event heading/meta/body/action alignment and bounded inspection access; no card collection, nested resource stack or competing action owner | no RunEvent meaning/derivation or local filter policy; no caller-authored header/row layout |
| `WorkbenchDisclosure` | bounded semantic expansion of the **same operator task** when the expanded content has a specific product meaning (for example a complete validation matrix) and persistent display would compete with that task | not a Technical-details, Supporting-material/history or generic metadata owner; no primary action ownership; no nested/adjacent disclosure stack; no substitute for Context, material selection or Evidence |
| `WorkbenchConfirmation` | the one modal Safety/exception confirmation owner. `kind="destructive"` uses Astryx `AlertDialog` for destructive/irreversible consent; `kind="safety"` uses Astryx `Dialog` for an explicitly DESIGN-authorized non-destructive mutation that requires exact facts for informed consent. Both own specific action/consequence copy, pending-state containment and explicit close | caller cannot choose Dialog versus AlertDialog or an arbitrary action variant; `kind` comes only from the P3/DESIGN interaction classification; no ordinary decision modal, early close while pending, mutation/admission policy or domain-specific decision semantics |
| `WorkbenchAction` | **command-only** semantic wrapper over Astryx `Button`; `IconButton` is used for dedicated icon-only commands; one primary command per view, specific action labels, foundation loading/disabled/focus behavior | no pure navigation; no multiple primary commands in one view; no destructive irreversible action without Confirmation; no authorization/admission/current-action policy |
| `WorkbenchResourceRow` | one scan-efficient resource item with identity, optional detail/meta and at most one explicit resource action; it is the item primitive consumed by `WorkbenchResourceList` | no collection heading/layout ownership; no resource query/mutation ownership; no interactive child inside an interactive row; no caller-selected card/button chrome |
| `WorkbenchResourceList` | one repeated related-resource collection over Astryx `List`/`ListItem` semantics, including collection label/empty treatment and consistent item/action affordance | no single-item pseudo-list, no heterogeneous workflow-material selector, no query/mutation ownership, no nested card system |
| `WorkbenchIcon` | canonical icon mapping, size and decorative/accessibility handling | no action/domain semantics |

Semantic heading, body, supporting and technical typography is owned by GW-DOC-WORKBENCH-THEME-V1 §7, while component anatomy and responsive grouping remain owned here. `WorkbenchSectionHeader`, `WorkbenchForm` peer identity, Review verdict/section, toolbar/rail, Dialogue, Timeline, tables and reusable Astryx field-owning controls must render their admitted semantic text role without feature-local heading font scales or double inset. A screen renderer may remove redundant *presentation* headings at its existing owner, but may not restyle a primitive descendant or replace content with small metadata to obtain density. W-04 alone owns the shared theme.css corrections after UI consumers settle; renderer agents own only permitted semantic JSX/props. Any necessary off-grant component or incorrect primitive API is a coordinator-blocked owner handoff, not silent CSS or source scope expansion.

The vocabulary is complete only when the structural/interaction primitives and the semantic composition components above are both present. This intermediate composition layer is mandatory: a screen may not replace `WorkbenchSection`, `WorkbenchFacts`, Review verdict/section anatomy, `WorkbenchResourceList`, `WorkbenchDocument` or `WorkbenchResult` with feature-local recurring JSX/CSS. Cohesive content owners such as `MarkdownEditor`, `MarkdownSourceEditor`, Markdown/CodeBlock rendering, the approved document-change specialist and domain-specific data projection remain content mechanisms only. They are fully governed by the composition and visual language below.

The exact filenames may be combined only when two rows remain one independently testable responsibility. Their semantic APIs/invariants may not be collapsed into a generic "panel/layout/slots" mega-primitive.

Adding a new Order-owned Workbench primitive is an architecture change. It requires an upstream DESIGN amendment proving that the mechanic is not already expressible by this vocabulary and that it represents a reusable interaction responsibility rather than feature convenience.

### 8.12A Information-visibility, inspection and composition ownership

This section technically realizes `GW-DOC-WORKBENCH-UX-V2 §11.4A/§12`. It does not create another semantic classification.

| P3 class / decision | Canonical technical owner | Technical constraint |
|---|---|---|
| Primary task information | owning primary interaction composition: `WorkbenchSurface`, `WorkbenchDialogue`, `WorkbenchReview`, `WorkbenchMasterDetail`, `WorkbenchSettingsLayout`, `WorkbenchTaskPanel`, Evidence or Terminal result as applicable | reachable without technical inspection; no inspector is the only owner of a current blocker/action |
| Supporting operator information | `WorkbenchFacts`, `WorkbenchResourceList`, `WorkbenchTimeline`, `WorkbenchReviewSection` or another specifically named bounded supporting region inside the owning primary composition | one semantic owner only; attempts/upstream material do not also produce a generic Supporting-material/history bar; repeated resources use the collection owner rather than screen-local row stacks |
| Operational detail | same semantic supporting owners, selected/expanded only when persistent display would compete with the task | may use `WorkbenchDisclosure` only for a specifically named expansion of the same task; never as generic technical/supporting storage |
| WorkItem-scoped Technical detail | the explicitly opened `WorkbenchContextPanel` populated by selection-aware `WorkItemContext` | absent from productive screen composition; grouped by the currently selected document/Run/proposal/approval/task/execution object; no local Technical-details accordion |
| Application/Settings Technical detail | one explicit Settings diagnostics/technical-inspection section under `WorkbenchSettingsLayout` | no per-Settings-section Technical-details accordions; exact values are Primary only while an explicit configuration task requires them |
| Diagnostic/console detail | Context/Settings diagnostics or Evidence only when intentional inspection requires the raw value | raw diagnostic/event/provider payloads remain absent from ordinary UI even when the human-readable condition blocks progress |
| Exact evidence identity/bytes | Evidence composition after intentional selection | becomes primary only while Evidence is the selected task |
| Mutation-consent exact facts | `WorkbenchConfirmation` only when exact facts are necessary for informed consent | bounded to the confirmation lifetime; not a general technical-inspection escape hatch |

When a technical/diagnostic condition owns attention, domain/presentation policy supplies a human-readable blocker/recovery description to `WorkbenchAttention`, `WorkbenchNotice` or the owning primary state. The primitive layer does not derive that meaning from raw codes.

**Composition law:**

- technical/supporting classification never creates a UI band by itself;
- adjacent/nested generic “Technical details”, “Supporting material”, “History”, “Details” or equivalent disclosure bars are structurally nonconforming;
- material/history selection has one selector/resource owner;
- WorkItem technical identity has one Context owner;
- editor controls remain adjacent to the source/preview canvas they control;
- repeated semantic facts/resources/Review sections use their canonical composition owner rather than feature-local section/list/card systems;
- `WorkbenchTaskPanel` actions live in its footer, not in arbitrary body flow;
- responsive recomposition may move Context or selectors, but cannot change classification, auto-open technical inspection or insert new disclosure bands.

`WorkbenchDisclosure` is therefore a narrow semantic-expansion primitive, not an inspection lane. `WorkbenchContextPanel` is the WorkItem technical-inspection boundary. Evidence owns exact evidence inspection. These responsibilities are not interchangeable by feature preference.

### 8.12A Closed design-bearing APIs and anti-compatibility law

Design-bearing Workbench primitives are intentionally **closed and non-backward-compatible** when their superseded API permits an invalid composition.

For a destructive replacement or required-absent owner:

- no deprecated prop alias, old-to-new prop translation, compatibility wrapper, temporary adapter, hidden legacy DOM, always-false legacy branch, feature flag, dual structural path or CSS override may preserve the superseded responsibility;
- no removed JSX/CSS/API is copied into the replacement as an implementation template;
- compile/type failures in old consumers after removal are a desired compliance signal and must be resolved by rewriting the consumer to its canonical interaction class;
- a consuming screen may not widen a primitive API merely to restore its previous layout;
- a new recurring semantic slot/consumer requires DESIGN/P4 authority before implementation;
- if no current authorized consumer remains for a primitive after migration, the primitive is deleted rather than retained speculatively.

A design-bearing owner is dispositioned by current DESIGN/P7 evidence, never by file age or LOC:

- `CONFORMING_NO_EDIT` when responsibility, API, topology and physical cohesion already conform;
- `BOUNDED_RESIDUAL` only when the owner/API/topology already conform and the remaining defect is strictly local (for example accessibility wiring or a bounded token/geometry defect);
- `DECOMPOSE_REFACTOR` when the semantic responsibility remains valid but multiple independently testable presentation responsibilities have accumulated in one production owner and must be split into the canonical same-layer components without preserving a catch-all API;
- `DESTRUCTIVE_REPLACEMENT` when ownership, topology, interaction grammar, semantic slots or public API freedom materially contradict this authority; the old implementation is purged before fresh authorship;
- `REQUIRED_NEW` for a canonical responsibility with an authorized current consumer and no conforming production owner;
- `REQUIRED_ABSENT` when a responsibility/API is forbidden or has no authorized current consumer.

A refactor/decomposition may reuse conforming leaf logic, but may not preserve a superseded structural API through aliases, wrappers or compatibility props.

Permanent architecture fitness must enforce both primitive API shape and the allowed production-consumer set. Unauthorized imports/usages are architecture failures.
### 8.12.1 Astryx foundation-conformance law

Order's semantic primitive boundary does not authorize rebuilding behavior that the pinned foundation already owns. For every §8.12 primitive, P7 first resolves the exact `@astryxdesign/core@0.7.13` component documentation recorded by `GW-DOC-EXTERNAL-FACTS`, then applies this precedence:

```text
Order product/workflow meaning
        ↓
Order semantic Workbench primitive
        ↓
suitable pinned Astryx component + supported props/variants/layout
        ↓
public theme tokens / canonical Order-only tokens
        ↓
custom CSS only for the residual mechanic the foundation does not expose
```

The local Workbench primitive remains necessary when it fixes an Order-wide semantic API, composition rule or product constraint. It is **not** permission to duplicate Astryx focus, keyboard, modal, field, selection, loading, disabled, responsive or theme mechanics behind a differently named wrapper.

Pinned Astryx guidance is incorporated as follows:

| Order concern | Pinned Astryx realization / best-practice consequence |
|---|---|
| application shell | `WorkbenchAppShell` composes one outer `AppShell`/toolbar with WorkItem identity hosted in its named target; `WorkbenchWorkItemShell` composes rail/primary/Context without recreating app-frame mechanics |
| named sub-page regions | use `Layout` for genuine named header/start/content/end/footer regions; use HStack/VStack/Grid-style layout primitives for simple stacking rather than a five-slot layout |
| action | `WorkbenchAction` delegates to `Button` or `IconButton`; one primary action per view, explicit verb/object labels, loading state for asynchronous actions, accessible label/tooltip for icon-only actions |
| navigation | pure navigation uses Astryx `Link`/native link semantics in the owning Toolbar/Identity/content slot; application history interception may preserve SPA behavior, but the rendered affordance is not a command Button |
| forms | use Astryx field-owning controls (`TextInput`, `TextArea`, `Selector`, `Typeahead`, etc.) directly inside `WorkbenchForm`; use `WorkbenchField`/Astryx `Field` only around a native/custom/third-party control that lacks its own field shell |
| bounded peer mode | `SegmentedControl` is valid for 2-5 mutually exclusive modes such as System/Light/Dark or Edit/Preview/Split; it is never lifecycle/page navigation |
| subordinate material selection | `WorkbenchSelector` uses Astryx `Selector` with `variant="secondary"` and `presentation="adaptive"`; this one documented foundation behavior owns popover versus compact-touch bottom-sheet presentation without feature-level overlay selection |
| uniform operational data | `WorkbenchTable` delegates to `Table`, uses deliberate density/dividers, stable identity and only the capabilities/plugins the use case needs |
| meaningful resource collection | prefer `List`/`ListItem` semantics to a button styled as a card/row; never place interactive descendants inside an interactive row |
| contextual overlay detail | constrained Context uses `Drawer`, with caller-owned `isOpen`, visible close action and focus return; a wide Context that must consume layout width is docked, not Drawer |
| bounded task/form | `WorkbenchTaskPanel` always uses `Dialog purpose="form"`; backdrop dismissal therefore cannot discard task input; do not nest Dialogs; Drawer is not a generic form container |
| non-destructive safety confirmation | `WorkbenchConfirmation kind="safety"` owns an Astryx `Dialog`; use only when P3/DESIGN explicitly requires exact facts for informed consent to the pending non-destructive mutation; confirm is the one primary command and Cancel remains secondary |
| destructive confirmation | `WorkbenchConfirmation kind="destructive"` owns Astryx `AlertDialog`; specific consequence/action copy, Cancel remains least-destructive focus target, and pending confirm remains open/loading until the effect settles |
| persistent feedback | `Banner` semantics under `WorkbenchNotice`; combine related same-status feedback, keep actionable errors present, and do not infer a live region from visual status |
| status emphasis | ordinary/common state is readable text/StatusDot; `Badge` is sparse emphasis for exceptional/actionable status, not metadata or every healthy row |
| spacing/layout | container owns padding; child margins do not recreate the inset; token spacing is used inside regions; one control size per row; density matches use frequency |
| responsive behavior | each region has an explicit recomposition contract; secondary material swaps/drops/recomposes before primary controls are universally shrunk into unusable widths |

#### Deliberate Order-specific divergences

Astryx is the interaction foundation, not product authority. Generic library advice is rejected where it would violate the higher-level Order contract:

- **No AppShell SideNav.** The Workbench P3 contract has one workflow rail and no second persistent outer navigation axis. AppShell is used without adding navigation merely because the slot exists.
- **No Astryx Stepper for the lifecycle rail.** Pinned Stepper guidance says to use another pattern above seven steps; Order has ten lifecycle stages and grouping them would change canonical workflow meaning. `WorkbenchRail` therefore remains a custom semantic primitive with its own ordered, accessible navigation behavior.
- **No SegmentedControl for lifecycle navigation.** Astryx defines it as a small mutually-exclusive mode/value input, not page/workflow navigation.
- **No Drawer for wide docked Context/master-detail.** Pinned Drawer guidance explicitly distinguishes floating detail from content that should reflow the page; wide docked surfaces use the owning layout composition instead.
- **No Badge saturation.** Order's dense professional language and Astryx guidance agree that common/default states and metadata remain ordinary text.

A library recommendation cannot silently change P3 information hierarchy, lifecycle meaning, current-action precedence or canonical state. If a suitable pinned Astryx component cannot satisfy an Order primitive without internal/private overrides, P7 returns to DESIGN rather than targeting foundation internals.

### 8.13 Target primitive API shapes

The primitive APIs are intentionally narrow. These shapes define semantic slots and structural degrees of freedom; implementation may adjust React typing syntax only where that does not add, remove or reinterpret a semantic slot. A vocabulary responsibility with no authorized consumer need not have a production module.

```ts
WorkbenchAppShell({ toolbar, destination })
WorkbenchWorkItemShell({
  workflowRail,
  primary,
  context: { open, onOpenChange, content } | null,
})
```

`WorkbenchAppShell` is mounted exactly once by `app.tsx`; Queue, Installation Settings, Project configuration and selected WorkItem workspace are exclusive destinations inside that one application frame. `WorkbenchWorkItemShell` is mounted only for a selected WorkItem and owns the recurring WorkItem chrome beneath the application shell. Neither API exposes generic `children`, `start`, `left`, `sidebar`, caller-defined columns, width or breakpoint configuration.

```ts
WorkbenchToolbar({
  orientation: { productLabel, destinationLabel },
  workItemSlotActive: boolean,
  projectContext?: {
    value: string,
    options: readonly string[],
    href: string,
    onNavigate: () => void,
    onChange?: (projectId: string) => void,
    configure?: { href: string, onNavigate: () => void },
  },
  account?: {
    label: string,
    readiness?: { label: string, tone: "neutral" | "success" | "warning" | "danger" },
    href: string,
    onNavigate?,
  },
  navigation: { label: "Settings" | "Work queue", href: string, onNavigate? },
  theme: { value: "system" | "light" | "dark", onChange },
})
WorkbenchUtilityLink({ label, detail?, icon?, href, onNavigate? })
WorkbenchIdentity({ identity, utilities })
WorkbenchRail({ items })
WorkbenchSectionHeader({ title, description?, action?, level?: 1 | 2 | 3 })
```

The closed presentation-only rail item shape is:

```ts
type WorkbenchRailItem = Readonly<{
  id: string;
  label: string;
  state: "current" | "reached" | "unreached";
  selected: boolean;
  statusLabel?: string;
  statusTone?: WorkbenchStatusTone;
  markerSymbol?: string;
  onInspect: () => void;
  command?: Readonly<{ label: string; onInvoke: () => void; disabled?: boolean; pending?: boolean }>;
}>;
```

`WorkbenchRail` supplies **Inspect [label]** and the optional direct command as independently accessible sibling controls, not arbitrary ReactNode slots. The adapter supplies generic inputs from existing core command admission and the existing WorkItem mutation owner; `disabled`/`pending` express only current local safety suppression. `WorkbenchSectionHeader.level` selects semantic heading markup in the owning renderer (default unchanged for existing consumers), and the theme alone controls typography. The Queue's primary page heading is level 1; section headings remain subordinate. No persisted rail state, DTO, new rail-policy function or action-slot framework is created.

Toolbar/identity/rail geometry is primitive-owned. `WorkbenchToolbar` receives only the P3-authorized orientation, optional Project context and exact global utilities; it exposes no generic content slots through which a caller can rebuild another header. `projectContext.value/options` are opaque presentation strings whose caller-supplied values must be exact canonical `ProjectId` values from the configured Project catalog; the primitive imports no Project/domain contract; when `options.length > 1` and `onChange` is present the primitive owns the compact Project selector, otherwise it renders orientation-only Project context without inventing another choice. The Project-context `configure` affordance is navigation-only and remains available with a single registered Project. The application route/dirty guard owns contextual Project switching, retaining the selected configuration sub-area. A selected WorkItem may have no `onChange`, so it cannot be retargeted across Projects. `account.readiness` is already-humanized status presentation only. `navigation` is the single global utility: `Settings` outside Installation Settings and `Work queue` inside Installation Settings. Project configuration retains access to global Settings and has one separate Project-context Configure action. `WorkbenchUtilityLink` is navigation-only and renders link semantics; it never converts Settings/account navigation into a command button. `WorkbenchToolbar` is application-global only. The Markdown source editor's compact editor-control region is specialist content owned by `GW-DOC-MARKDOWN-WORKBENCH`; it may compose approved atomic actions/formatting controls but must not consume `WorkbenchToolbar` or emulate application orientation/Project/account/theme utilities. `WorkbenchRail.items` carries only the closed generic state/Inspect/optional-command presentation above. Callers cannot set width or derive admission from markers. WorkItem identity/actions are portaled into the one toolbar target, not a second identity row.

```ts
WorkbenchSurface({ attention?, material })
WorkbenchAttention({ title, description?, feedback?, action? })
WorkbenchSectionHeader({ title, description?, action? })
WorkbenchSection({ title?, description?, action?, content })
WorkbenchFacts({
  label?,
  items: [{ id, label, value, emphasis?: "normal" | "strong" }],
})
WorkbenchDocument({
  title,
  description?,
  status?,
  action?,
  content,
  details?: { label, content },
})
WorkbenchResult({
  title,
  status,
  summary?,
  sections?,
  resources?,
  action?,
})
WorkbenchSelector({
  label,
  groups: [{ label?, items: [{ id, label, detail?, selected, onSelect }] }],
})
```

`WorkbenchSurface` exposes no selector/start/aside/master/columns/breakpoint props. Its `attention` slot is optional and semantic: when present it contains the one owning `WorkbenchAttention` composition for an interaction class that explicitly owns genuine current attention. It is not a generic heading/top-content/status slot, and absent attention creates no wrapper or geometry. `WorkbenchAttention` receives already-humanized attention meaning; it cannot serialize stage/status/material tuples. `WorkbenchSectionHeader`, document status/action, result headers/status and Evidence identity belong to the owning material composition. `WorkbenchSelector` is only a bounded peer-selection primitive for consumers explicitly allowlisted by P4; it is never generic workflow-material navigation.

```ts
WorkbenchDialogue({ transcript, activity?, relatedMaterial?, composer?, state? })
WorkbenchReviewVerdict({ label, description?, tone, currentness? })
WorkbenchReviewSection({ title, description?, content })
WorkbenchReview({
  title,
  description?,
  verdict,
  sections,
  decisions,
})
WorkbenchMasterDetail({
  master: {
    label,
    items: [{ id, label, detail?, state?, selected, onSelect }],
  },
  detail,
})
```

Dialogue owns transcript/supporting-activity/composer mechanics but not send eligibility. Its narrow API has no generic header, workflow-state summary or technical-detail slot. OPEN/REQUIRED_INPUT/PROCESSING are interaction classifications used to select transcript/composer/state behavior, not ordinary taxonomy labels to print as primary copy. Raw technical identity routes to explicit WorkItem Context/Evidence. Review owns the outer hierarchy and accepts only its named verdict/section/decision responsibilities; it has no arbitrary `body` slot, selector, attention or technical-detail escape. A Review section may contain approved leaf content or a canonical supporting composition such as `WorkbenchFacts`/`WorkbenchResourceList`, but cannot create another Review hierarchy. Master/detail exposes no arbitrary master-content slot and no master width/collapse/count configuration. The master is a scan-efficient item list only; task objective/state and subordinate attempt selection are allowed there, while task contract, blocker/action, validation, chronology, evidence and resources remain detail-owned.

```ts
WorkbenchContextPanel({ title, onClose, sections })
WorkbenchTaskPanel({ open, title, description?, onOpenChange, body, feedback?, footer, onSubmit? })
WorkbenchSettingsLayout({ navigation, content, boundedContent? })
```

Context and Task panel remain distinct: Context is secondary WorkItem information; Task panel is transient. Installation Settings and Project configuration are alternative uses of the same `WorkbenchSettingsLayout`, never simultaneous navigation compositions.

```ts
WorkbenchForm({ content, actions, feedback?, onSubmit?, peerSelection?, fieldGroups? })
WorkbenchField({ label, description?, control, error? })
WorkbenchStatus({ tone, label, icon? })
WorkbenchNotice({ tone, title, description?, action? })
WorkbenchState({ kind, title, description?, action? })
```

WorkbenchForm retains the existing ordinary field-stack API. The D05.5 configuration peer-editor extension uses the following closed presentation inputs (readonly properties/collections; names below denote component-local types, not domain contracts):

```ts
type WorkbenchChoice = Readonly<{ id: string; label: string; detail?: string; disabled?: boolean }>;
type WorkbenchControlledChoice = Readonly<{
  label: string; value: string | null; items: readonly WorkbenchChoice[];
  onChange: (id: string) => void; disabled?: boolean;
}>;
type WorkbenchCommand = Readonly<{
  id: string; label: string; onInvoke: () => void; disabled?: boolean;
  icon?: WorkbenchIconName; iconOnly?: boolean; testId?: string;
}>;
type WorkbenchPeerSelection = WorkbenchControlledChoice & Readonly<{
  identity: Readonly<{ id: string; title: string; description?: string }> | null;
  category?: WorkbenchControlledChoice;
  search?: Readonly<{ label: string; value: string; onChange: (value: string) => void; disabled?: boolean }>;
  commands?: readonly WorkbenchCommand[];
}>;
type WorkbenchFormField = Readonly<{ id: string; control: ReactNode }>;
type WorkbenchFormRow = Readonly<{
  id: string; label?: string; detail?: string;
  fields: readonly WorkbenchFormField[]; commands?: readonly WorkbenchCommand[];
}>;
type WorkbenchFormGroup = Readonly<{
  id: string; title: string; description?: string; placement: "before" | "after";
  fields?: readonly WorkbenchFormField[]; rows?: readonly WorkbenchFormRow[];
  addFields?: readonly WorkbenchFormField[]; commands?: readonly WorkbenchCommand[];
}>;
```

`peerSelection?: WorkbenchPeerSelection` and `fieldGroups?: readonly WorkbenchFormGroup[]` extend the existing Form props. `identity` is the selected subject heading, not another selection state: its ID equals `value`, or both are null. The controlled value may remain selected when search hides its item; the primitive never selects a fallback. Category and peer options retain supplied order; the feature guards changes. Fields are individual labeled leaf controls (including read-only leaf information), never row/group/layout trees; use Astryx field-owning leaves directly and WorkbenchField only for controls without a field shell. Rows and groups retain stable supplied identities and order; Form renders group fields, rows, addFields and group commands in that order, and row label/detail, fields and row commands in one owned row. Group placement is relative to the single primary editor `content` leaf. Selected identity and group headings use WorkbenchSectionHeader; Form renders the supplied commands through WorkbenchAction as non-submit controls. The existing `actions`, `feedback` and `onSubmit` remain the sole form-level action, feedback and submit regions. Ordinary field-stack consumers retain their existing content composition. WorkbenchForm alone composes these using pinned public Astryx List/ListItem, Selector, TextInput, supported layout/spacing primitives, WorkbenchSectionHeader and WorkbenchAction as appropriate. Its peer-selection region is local to the form, not WorkbenchMasterDetail, a second persistent navigation system or a generic columns/slots escape hatch. It owns wide selection/editor columns, constrained selector-before-editor reflow, repeated row alignment, peer commands outside list scrolling, a bounded non-scrolling body for a primary editor without additional after-content fields, otherwise one form-body scroll owner, and actions outside that body. Use existing Workbench responsive/theme roles, not a feature viewport hook; keep ordinary Form and TaskPanel consumers unchanged. Features supply labels/identities, controlled values, leaf field/editor content and callbacks; no schema/query/domain semantics, raw layout, interactive row reconstruction or visual variants in the primitive's API. Features derive semantic meaning and pass the resulting generic tone/kind; they do not choose raw color or feature-specific status chrome.

```ts
WorkbenchTable({ label, columns, rows, selection? })
WorkbenchTimeline({ label, items, identity?, selectionControls?, empty?, liveEdge? })
WorkbenchResourceRow({ id, label, detail?, meta?, action? })
WorkbenchResourceList({ label?, items, empty? })
WorkbenchDisclosure({ label, content })
WorkbenchConfirmation({
  kind,
  open,
  title,
  description,
  confirmLabel,
  pending,
  onConfirm,
  onOpenChange,
})
```

The timeline's named inputs replace arbitrary header and row ReactNode slots:

```ts
type WorkbenchTimelineIdentity = Readonly<{ id: string; title: string; detail?: string }>;
type WorkbenchTimelineItem = Readonly<{
  id: string; group?: string; heading: string;
  icon?: WorkbenchIconName; tone?: WorkbenchStatusTone;
  timestamp: Readonly<{ iso: string; label: string; detail: string }>;
  subject?: string; summary?: string;
  actions?: readonly WorkbenchCommand[];
}>;
```

`identity?: WorkbenchTimelineIdentity`, `selectionControls?: readonly WorkbenchControlledChoice[]` and `items: readonly WorkbenchTimelineItem[]` are controlled presentation inputs; the feature supplies exact identity, ordered options, guarded handlers, row meaning, timestamp labels and exact inspection callbacks. `empty?: Readonly<{ label: string; action?: WorkbenchCommand }>` replaces arbitrary empty-state JSX; `label` and existing `liveEdge` retain their meanings. Timeline renders the heading, identity, full-width labeled Selector fields, date groups, one compact ListItem per supplied event and its own semantic icon/status, time element, subject, bounded summary and ghost inspection commands. It owns stable row keys, scroll/anchor mechanics and empty-state action presentation. Optional semantic tone defaults to neutral; no repeated status label or mandatory status dot. Commands retain supplied identity/order and accessible labels; icon-only rendering requires a supplied icon and retains its label. No arbitrary header, body, evidence or action JSX. Table/timeline data remains feature-owned; the primitives own visual rhythm and interaction mechanics. Confirmation owns modal accessibility and the fixed substrate/action role implied by the P3/DESIGN `kind`, not the decision to open or mutation executed. `kind="safety"` is primary-action Dialog consent; `kind="destructive"` is destructive-action AlertDialog consent. Callers never pass an arbitrary visual action tone.

`WorkbenchAction`, `WorkbenchResourceRow`, `WorkbenchIcon`, `WorkbenchSectionHeader` and toolbar groups remain narrow atoms under these contracts. `WorkbenchResourceRow` is not a feature-level collection owner: repeated resources are supplied through `WorkbenchResourceList`.

### 8.14 Primitive API laws

All Order-owned Workbench primitives obey the applicable laws:

1. **Domain-blind:** primitives import no WorkItem/Run/RunEvent/ExecutionTask/WorkStage/proposal/Approval domain types.
2. **Query-blind:** primitives execute no TanStack queries/mutations and own no invalidation.
3. **Policy-blind:** primitives do not decide current attention, reached state, input eligibility, blocker ownership, lifecycle progression, validation or command admission.
4. **Count-blind topology:** collection length may alter rows/items but never selects another persistent topology.
5. **Single responsive owner:** structural responsive decisions are primitive-owned under §8.10; feature components do not choose structural markup through viewport hooks.
6. **Token-owned geometry:** context/master widths, toolbar/identity/attention heights, field/control heights and structural gaps use `GW-DOC-WORKBENCH-THEME-V1` canonical geometry/spacing tokens; callers do not pass ad-hoc values.
7. **Named constrained slots:** no arbitrary `start`, `sidebar`, `columns`, `width`, `breakpoint`, generic `slots` or mega-variant API.
8. **Composition over configuration:** different interaction classes use their primitive composition rather than one configurable super-layout.
9. **Accessible behavior is primitive-owned:** drawers, modal focus return, disclosure semantics, rail scrolling, dialogue focus/scroll, table selection/focus and field labeling are implemented once.
10. **Semantic visual ownership:** status/notice/action tone is generic semantic input; raw palette values never cross into feature props.
11. **Astryx foundation reuse:** a Workbench primitive that has a suitable pinned Astryx substrate composes that component and its public props instead of rebuilding its behavior/accessibility/state mechanics in raw HTML/CSS.
12. **Astryx containment:** feature surfaces do not directly import a foundation component whose mechanic is owned by a Workbench primitive; foundation components are consumed at the semantic owner or as an explicitly approved §8.19 leaf.
13. **Props/tokens before CSS:** use pinned component variants, sizes, density, padding/alignment/layout props and public theme tokens before adding custom styling; private `--_` variables, generated/internal class names and descendant targeting of foundation internals are prohibited.
14. **Foundation-leaf containment:** approved leaves from §8.19 may render only inside the primitive slot that gives them context; they cannot create outer topology or a parallel visual grammar.
15. **Specialized renderer containment:** CodeMirror/Markdown/raw evidence renderers own content mechanics only and consume the same design tokens/theme.
16. **Closed extension:** a new reusable primitive, visual role or semantic tone requires DESIGN authority and permanent fitness coverage.
17. **No structural escape hatch:** generic `ReactNode`/children content is permitted only at explicitly leaf-level content boundaries. A component that owns a hierarchy may not expose an unconstrained slot that lets a feature recreate that hierarchy, section system, collection grammar or responsive topology locally.
18. **Physical cohesion:** when one production renderer owns multiple independently testable semantic presentation responsibilities, P7 decomposes it into the minimum same-layer component modules authorized by this P4 vocabulary instead of preserving a route-sized catch-all.

### 8.15 Canonical screen-construction grammar

The functional interaction classes in `GW-DOC-WORKBENCH-UX-V2 §13` map exactly:

```text
Operational scan
  -> WorkbenchSurface
     attention = absent
     material = WorkbenchSectionHeader as needed
              + WorkbenchTable
              + WorkbenchStatus / WorkbenchNotice / WorkbenchAction

Form / configuration
  -> WorkbenchForm
     + Astryx field-owning controls directly
       OR WorkbenchField only for a control without its own field shell
     + WorkbenchNotice / WorkbenchStatus / WorkbenchAction

Document
  -> WorkbenchDocument as the one primary material
     + document identity/currentness/action owned by WorkbenchDocument
     + DESIGN-authorized supporting facts use WorkbenchFacts
     + specialized document/editor renderer is the one content leaf
     + optional genuine WorkbenchAttention only when the exact Document interaction owns current human attention
     + repeated subordinate resources use WorkbenchResourceList; a single resource uses an explicit Action/link treatment rather than a one-item pseudo-list
     + exact technical identity routes to WorkItem Context / Evidence
     + no generic WorkbenchSelector / WorkbenchDisclosure / outer workflow wrapper

Dialogue
  -> WorkbenchDialogue(transcript, activity?, relatedMaterial?, composer?, state?)
     + no outer WorkbenchSurface / WorkbenchAttention wrapper
     + current human input, processing/open continuation and bounded activity remain Dialogue-owned
     + historical current-owner return is an explicit surrounding action treatment only when required by the exact historical-inspection contract

Review
  -> WorkbenchReview
     outer WorkbenchSurface / WorkbenchAttention = absent
     + one WorkbenchReviewVerdict
     + ordered WorkbenchReviewSection children for the DESIGN-declared review responsibilities
     + WorkbenchFacts / WorkbenchResourceList / approved specialist leaves only inside the section that owns them
     + WorkbenchStatus / WorkbenchNotice as semantic content inside the declared Review regions
     + WorkbenchAction for already-derived decisions
     + exact technical identity routes to WorkItem Context / Evidence
     + no arbitrary review-body hierarchy, selector/material-navigation or generic WorkbenchDisclosure slot

Operational master/detail
  -> WorkbenchMasterDetail
     master = WorkbenchTable or compact scan
     detail = WorkbenchSurface
              attention = WorkbenchAttention for the current task
              material = selected task/attempt material

Evidence
  -> WorkbenchSurface
     attention = absent
     material = WorkbenchSectionHeader + approved CodeBlock/raw-content leaf

Terminal result
  -> WorkbenchSurface
     attention = absent
     material = WorkbenchResult
                + product-facing result status/outcome
                + ordered WorkbenchSection content
                + WorkbenchResourceList where repeated resources exist
                + permitted result action

Compact context
  -> WorkbenchContextPanel hosted only by WorkbenchWorkItemShell

Task panel
  -> WorkbenchTaskPanel
     content = exactly one Form/configuration composition

Safety/exception
  -> WorkbenchNotice / WorkbenchState for inline owning feedback
     OR WorkbenchConfirmation for modal confirmation
```

Canonical application services resolve as:

| Service/material | Required primitive composition |
|---|---|
| Work queue | `WorkbenchAppShell -> WorkbenchSurface(attention absent, material WorkbenchSectionHeader(level 1) + WorkbenchTable)`; readiness/source diagnostics use `WorkbenchNotice`; no WorkItem title/rail |
| Create WorkItem/remediation | `WorkbenchAppShell` hosts the current destination and `WorkbenchTaskPanel -> WorkbenchForm` contains the transient creation/configuration task; Astryx field-owning controls are leaves and `WorkbenchField` is only for a control without its own field shell |
| Installation Settings | `WorkbenchAppShell -> WorkbenchSettingsLayout -> WorkbenchForm` + field-owning controls / Field fallback + Status/Notice/Confirmation; repositories, accounts, shared skills |
| Project configuration | `WorkbenchAppShell -> WorkbenchSettingsLayout -> WorkbenchForm` with one routed Project identity; Models, Workflows and References are exclusive Form/configuration screens, never WorkItem lifecycle screens |
| WorkItem shell | `WorkbenchAppShell -> WorkbenchToolbar(WorkItem target hosting WorkbenchIdentity) + WorkbenchWorkItemShell(WorkbenchRail + one primary composition + optional WorkbenchContextPanel)` |
| Work request/lifecycle document | direct `WorkbenchDocument` composition with DESIGN-authorized `WorkbenchFacts` and one specialized document/editor content leaf; where the selected/current Document interaction has genuine human attention, the Document owner may compose the one optional `WorkbenchAttention` region defined by its exact interaction contract; no generic `WorkbenchSelector` or outer workflow wrapper |
| Active/historical STAGE Run | direct `WorkbenchDialogue`; current human-action feedback/composer/state remains Dialogue-owned, while historical current-owner return uses the one explicitly authorized attention/action treatment outside the transcript only when that return is genuinely current |
| Proposal / Readiness / Approval / Acceptance | one direct `WorkbenchReview` primary composition built from one `WorkbenchReviewVerdict` plus DESIGN-declared `WorkbenchReviewSection` children; structured facts use `WorkbenchFacts`, repeated package/history/evidence access uses `WorkbenchResourceList`, Proposal mutation content uses the approved document-change specialist, exact technical identity routes to WorkItem Context/Evidence, and REQUIRED_INPUT in Readiness replaces Review with Dialogue for that turn; no arbitrary body hierarchy, selector/disclosure/outer `WorkbenchSurface`/`WorkbenchAttention` wrapper |
| Implementation | `WorkbenchMasterDetail(master scan, detail WorkbenchSurface)` |
| Run chronology | `WorkbenchTimeline` owns named identity, controlled local selection fields, row slots, date labels, chronology scrolling and live anchor; features supply canonical event content and exact actions, not header or row hierarchy |
| Evidence/raw material | one `WorkbenchSurface` with attention absent and `WorkbenchSectionHeader + approved raw-content leaf` in material; it replaces rather than nests inside the owning primary composition |
| Complete/result | one `WorkbenchSurface` with attention absent and one `WorkbenchResult` in material; repeated resources use `WorkbenchResourceList` and semantic subsections use `WorkbenchSection` |
| Context | `WorkbenchContextPanel` only through `WorkbenchWorkItemShell` |
| Safety/confirmation | `WorkbenchConfirmation` with P3/DESIGN-derived `kind="safety" | "destructive"` |

A feature/service therefore classifies its interaction under P3, chooses the fixed composition above, maps canonical state into generic primitive values, then supplies domain content. It does not design a new UI grammar.

### 8.16 Primitive-consumer boundaries

The target dependency is:

```text
canonical domain/query state
        |
pure lifecycle + presentation policy
        |
feature/service adapter or specialized content renderer
        |
Order Workbench primitives
        |
approved foundation leaves / semantic HTML
        |
DOM/CSS
```

Examples:

- `app.tsx` mounts the one `WorkbenchAppShell`, supplies its global toolbar and current application destination, routes creation to `WorkbenchTaskPanel`, dirty navigation to `WorkbenchConfirmation` and toolbar utility state to `WorkbenchUtilityLink`; no destination mounts another AppShell or application toolbar.
- `WorkItemIdentityRow.tsx` maps identity/status/utilities to `WorkbenchIdentity`.
- `WorkflowRail.tsx` maps reached/current presentation into `WorkbenchRail`.
- `WorkflowStepFrame.tsx`, `WorkflowStepSummary`, `WorkflowStepIndex`, `PrimaryMaterialFrame` and `WorkflowMaterialSelector.tsx` are absent. Screen owners select and compose the canonical interaction class directly; no generic workflow-state/material adapter survives.
- `ActivityWorkspace.tsx` / `ActivityComposer.tsx` map transcript/composer content into `WorkbenchDialogue`.
- `RunEventTimeline.tsx` maps canonical event presentation into `WorkbenchTimeline`.
- `ProposalReview.tsx`, `ReadinessWorkspace.tsx`, `SignoffReview.tsx` map review content into `WorkbenchReview`.
- `ExecutionWorkspace.tsx` maps task/attempt scan into `WorkbenchMasterDetail`, current-task detail into one `WorkbenchSurface` with genuine current attention, validation scan into `WorkbenchTable`, and chronology into `WorkbenchTimeline`; explicit Evidence selection replaces the detail primary composition instead of nesting another surface.
- `WorkItemContext.tsx` supplies content to `WorkbenchContextPanel`.
- `CreateWorkItem.tsx`, `SettingsWorkspace.tsx` and `OpenCodeAccountSettings.tsx` map form/configuration semantics into `WorkbenchForm`; they render Astryx field-owning controls directly and use `WorkbenchField` only for a native/custom/third-party control without its own field shell.
- specifically named same-task expansion may use `WorkbenchDisclosure`; WorkItem technical inspection routes through `WorkItemContext` → `WorkbenchContextPanel`; Settings technical diagnostics route through one Settings inspection section; semantic feedback uses `WorkbenchNotice`; semantic state uses `WorkbenchStatus`.

No feature/service adapter owns CSS establishing a primitive-owned layout/mechanic or chooses visual values outside `GW-DOC-WORKBENCH-THEME-V1`.

### 8.17 Complete production-renderer coverage audit

The following matrix covers the PR #59 production TSX renderers plus the two explicitly planned S-05 Project-configuration adapters; those two entries are obligations, not claims that their files already exist. `main.tsx` is bootstrap only and is not a renderer contract. `http.ts`, `query-keys.ts`, `workbench-presentation.ts`, `markdown-source-formatting.ts` and the bounded `OpenCodeAccountControl.tsx` account query/presentation adapter are non-rendering modules.

| Production renderer | Target UI-language coverage | Current mechanism specifically superseded where applicable |
|---|---|---|
| `app.tsx` | Layout, Toolbar with WorkItem-only title target and Project Configure link, UtilityLink, TaskPanel, Confirmation, Notice/State + theme choice leaf | second WorkItem header, direct Drawer/AlertDialog or bespoke utility chrome |
| `SettingsWorkspace.tsx` | Installation Settings only: SettingsLayout + Form + field-owning controls / Field fallback + SectionHeader + Status/Notice + Confirmation + Action | bespoke settings sidebar/buttons/cards/form controls |
| `ProjectConfigurationWorkspace.tsx` (S-05 new) | selected READY Project/root from application route, single Models/Workflows/References navigation with existing SettingsLayout, no editor-local Project picker | duplicate installation Settings editor or new Project registry |
| `ProjectReferenceSettings.tsx` (S-05 new) | Project-only STAGE external-reference grant Form using existing OrderConfig expected-SHA mutation | global reference-root editor in RepositorySettings or separate writer |
| `AgentInstructionsSettings.tsx` | shared Form/embedded MarkdownEditor editing behavior consumed separately by installation Skill library and Project Workflows; category/role peers and fieldGroups under D05.3/5, same whole-document expected-SHA custody | feature-owned selection/editor columns, repeat-row mechanics, operational MasterDetail in Settings, competing persistent navigation, nested sections, facts-first detail, fractional/clipped editor, duplicate form/Save and shadow instruction store |
| `OpenCodeAccountSettings.tsx` | Form + Astryx field-owning controls / Field fallback + SectionHeader + Status/Notice + Confirmation + Action/ResourceRow | bespoke account rows/input styling and direct AlertDialog |
| `CreateWorkItem.tsx` | TaskPanel header/body/footer + Astryx field-owning controls / Field fallback + Status/Notice | raw feature-styled select/input/form spacing; Form actions inside Dialog body; local Technical-details disclosure |
| `WorkItemQueue.tsx` | Surface + WorkbenchSectionHeader(level 1) + Table + Status + Action, with a single page heading | orphan screen-level `h3`, direct table grammar or feature-owned responsive row styling |
| `WorkItemWorkspace.tsx` | WorkItem-owned title/editor/Context/Archive subtree portaled to Toolbar target + Rail/Confirmation + canonical primary material | duplicate identity row, generic current-owner Start banner, independently inferred rail command or native workflow buttons |
| `WorkItemIdentityRow.tsx` | thin identity adapter -> `WorkbenchIdentity` inside the toolbar target | no standalone identity header, mutation or duplicated WorkItem title |
| `WorkflowRail.tsx` | thin stage-label/marker/admitted-command adapter -> `WorkbenchRail` with independent Inspect/command controls | no eligibility decision, hidden mutation-on-select or own rail geometry |
| `PreSignoffStageWorkspace.tsx` | direct canonical Document/Dialogue/Review/Evidence/State selection and composition; subordinate attempts/upstream/evidence use interaction-specific resources/actions only | generic workflow-step frame/summary; heterogeneous workflow-material selector; count-selected side index; duplicate Supporting-material/history disclosure |
| `ActivityWorkspace.tsx` | Dialogue + Status/Notice + Timeline + Action; selected technical identity routes to Context | bespoke dialogue heading/composer geometry; local Technical-details disclosure |
| `ActivityComposer.tsx` | Dialogue composer slot + approved Chat leaf + Notice/State | feature-level composer layout |
| `RunEventTimeline.tsx` | Timeline's named identity/selectionControls and event content slots + canonical status/icon and subordinate Action; exact event/proposal/evidence identity routes to existing Review/Context/Evidence | feature-authored header/row geometry, bespoke ordered-list/event card layout, crowded segmented controls, repeated status/action slabs; Timeline technical-details disclosure |
| `DocumentWorkspace.tsx` | WorkbenchDocument + Facts + Notice/State + Confirmation + MarkdownEditor; technical identity routes to Context; no feature-local document-facts/aside composition | direct AlertDialog; bespoke local technical disclosure/state layout; screen-local fact/aside grammar |
| `MarkdownEditor.tsx` | specialized renderer inside WorkbenchDocument content or D05.5 Settings Form as a content leaf (embedded mode delegates to the one form submit owner, no nested form); one compact editor-control region + Status/Notice + approved Markdown/segmented leaves; overflow-before-wrap formatting composition and direct control→canvas adjacency | bespoke multi-row toolbar; local Technical-details strip; unrelated band between editor controls and canvas |
| `MarkdownSourceEditor.tsx` | specialized CodeMirror renderer consuming canonical tokens | editor-local colors/geometry outside token contract prohibited |
| `ProposalReview.tsx` | Review + ReviewVerdict + ReviewSection + approved DocumentChangeView + Facts/Status/Notice + Action; a raw diff is not the primary human review surface | bespoke review headings/state blocks; raw CodeBlock diff as the Review body |
| `DocumentChangeView.tsx` | approved Proposal Review specialist: governed proposed-document content with visibly marked changed regions and secondary Git-derived exact-diff inspection only | raw unified-diff primary body; independent Review shell; persistent proposal state/model |
| `ReadinessWorkspace.tsx` | direct Review + ReviewVerdict + ReviewSection + Facts/ResourceList/Status/Notice; REQUIRED_INPUT replaces Review with Dialogue for that turn | generic WorkflowStepFrame composition; generic Readiness material selector; screen-local readiness section/grid grammar |
| `AcceptanceWorkspace.tsx` | direct Review + ReviewVerdict + ReviewSection + Facts/ResourceList; current exact hold/recovery and read-only historical proof | nested Review, generic selector, manual QA acceptance, local state authority, synthetic validation or delivery |
| `SignoffReview.tsx` | direct Review + ReviewVerdict + ReviewSection + Facts/ResourceList + approver control + Status/Notice + Action; technical identity routes to Context | generic side index; local/package/task Technical-details disclosures; bespoke approval section/card/action layout |
| `ExecutionWorkspace.tsx` | MasterDetail + Surface/Attention + Table + Timeline + Status/Notice + ResourceList/Action; same-task validation expansion may use Disclosure; technical identity routes to Context/Evidence | generic side index; generic Technical-details disclosure; bespoke validation matrix/task detail layout |
| `EvidenceViewer.tsx` | Surface + SectionHeader + State + approved CodeBlock leaf | bespoke section heading |
| `TerminalResult.tsx` | Surface + WorkbenchResult + Section + ResourceList + Status + approved Markdown/CodeBlock/peer-view leaves | bespoke result status/heading/section/resource grammar |
| `WorkItemContext.tsx` | ContextPanel + Section + Facts + Status/Notice + approved MetadataList leaf; selection-aware technical projection for document/Run/proposal/approval/task/execution identities | nested WorkItem Technical-details disclosure; feature-local technical inspector outside Context |
| existing `ui/src/primitives/*.tsx` | implementation evidence only. The §8.12 responsibility vocabulary and closed APIs are authority; production modules exist only for responsibilities with authorized current consumers. | current primitive implementation may reveal useful capability or defects but may not define topology, geometry, responsive behavior, component API shape or preservation targets |

Every production renderer added later must be added to this matrix (or its canonical successor) in the same DESIGN/P7 authority that introduces it. An unclassified production renderer is an architecture failure.

### 8.18 Theme-language integration boundary

Exact visual tokens, System/Light/Dark behavior, component visual parity and CSS governance are canonically owned by `GW-DOC-WORKBENCH-THEME-V1`.

This component architecture imposes only the integration law:

- every §8.12 primitive consumes the canonical theme roles for its visual treatment;
- every §8.19 approved leaf/specialist inherits or bridges to those same roles;
- feature/service adapters may supply semantic tone/variant choices admitted by the primitive API but never raw colors/type/spacing/radii/shadows;
- responsive composition may change structure only under §8.10; theme changes never select another component tree/topology;
- a new visual role/token belongs in `GW-DOC-WORKBENCH-THEME-V1`; a new reusable component responsibility belongs here. Neither concern is invented locally in P7.

The current UI/CSS is migration evidence only. Exact remediation and token/style certification are governed by the theme owner.

### 8.19 Approved foundation leaves and specialist renderers

The closed primitive system does not require pointless one-line wrappers. The following leaves are approved **only inside the owning primitive composition**:

| Foundation/specialist | Allowed use | Boundary |
|---|---|---|
| Astryx `Theme` | root theme substrate only | mounted once at application root; feature modules do not create theme islands |
| Astryx `Link` | pure application/document/external navigation inside the owning Toolbar/Identity/content slot | use link semantics for navigation rather than `WorkbenchAction`/Button; external-link safety/accessible labeling remain foundation-owned |
| Astryx `SegmentedControl` / `TabList` | SegmentedControl for 2-5 peer modes such as theme or Edit/Preview/Split; TabList only where true tab/page navigation semantics are required | SegmentedControl is never workflow navigation; neither may alter outer topology |
| Astryx `Selector` | exact substrate of `WorkbenchSelector` for subordinate single-material selection; also the controlled local peer/group field inside WorkbenchForm and Activity view/order fields inside WorkbenchTimeline | WorkbenchSelector alone owns single-material selection; the Form/Timeline owners compose their DESIGN-admitted local selectors using the public adaptive surface, not feature-authored overlay/selection mechanics |
| Astryx `TextInput` | ordinary Form/configuration text fields inside `WorkbenchForm`; additionally, a DESIGN-declared text search/filter leaf inside an Operational-scan composition such as `SURF-QUEUE-001` | use native label/description/status semantics; operational search remains a leaf and cannot create toolbar/application chrome or filtering policy |
| other Astryx field-owning controls (`TextArea`, `Selector`, `Typeahead`, `RadioList`, `MultiSelector`, etc.) | ordinary Form/configuration fields inside `WorkbenchForm` | use their native label/description/status contract; do **not** wrap them in `WorkbenchField`/`Field` |
| Astryx `Field` via `WorkbenchField` | label/help/status shell around a native/custom/third-party control that has no field shell | exact label/description/status accessibility wiring remains foundation-owned |
| native control where no suitable Astryx control exists | control slot inside `WorkbenchField` only | use only when native semantics are required or the catalog has no fit; no feature-owned styling |
| Astryx `Markdown` | document/result rendering | readable measure/theme inherited from content owner |
| Astryx `CodeBlock` | evidence/raw code and optional secondary Git-derived exact-diff inspection | bounded scrolling/theme inherited; raw diff is not the primary Proposal Review information design |
| Astryx `MetadataList` | secondary/technical structured metadata | not primary workflow hierarchy |
| Astryx `ChatLayout`, `ChatMessage`, `ChatMessageMetadata` and `ChatComposer` leaves | only inside `WorkbenchDialogue` | dialogue geometry/input policy remain Workbench-owned; provider-native/raw tool records are not rendered as Chat tool-call content |
| CodeMirror via `MarkdownSourceEditor` | exact Markdown source editing | consumes canonical editor/color/type/focus tokens; no independent palette |
| `DocumentChangeView` specialist | Proposal Review mutation content: render the proposed governed document in document context with changed regions visibly marked and enough unchanged context to understand the mutation; may expose an exact diff derived by Git from the exact base and proposal content only as secondary inspection | consumes canonical Markdown/base/proposal content; any secondary diff is derived presentation; derives no proposal authority/acceptance policy; does not create another Review shell or persistent document model |
| semantic HTML (`section`, `p`, `dl`, `code`, lists, `a`) | content semantics and true external/document links inside primitive slots | no independent layout/color/type system; links use accent/link token + underline/focus grammar |

Direct feature/service use of Astryx `Button/IconButton`, reusable status `Badge/Banner`, structural `AppShell/Layout/Drawer/Dialog`, material-selection `Selector`, or `AlertDialog` is not approved when the corresponding mechanic is owned by a Workbench primitive. Those Astryx components are the preferred **substrates inside the owning primitive**, not an alternate feature-level UI language. Field-owning controls and other §8.19 leaves remain direct leaves only within their authorized composition.

### 8.20 CSS/theme ownership consequence

`GW-DOC-WORKBENCH-THEME-V1` owns the complete `ui/src/theme.css` token/presentation stylesheet contract and the narrow `ui/src/styles.css` import/reset boundary.

For this component architecture:

- primitive selectors corresponding to §8.12 are the only reusable component-style owners;
- feature/service renderers do not style primitive internals or establish alternate component chrome;
- specialist selectors remain content-mechanics-only and consume the canonical theme roles;
- structural breakpoint selectors remain constrained by §8.10;
- obsolete feature-era visual/layout selectors are deleted when their renderer migrates to its canonical primitive composition.

## 9. Material and action composition

### 9.1 Pre-signoff

The current material resolver uses `deriveReachedStages` and the shared STAGE interaction derivation.

For the current step:

1. mutation conflict/reconciliation requirement;
2. required human input;
3. exact stage decision or accepted publication settlement under P3 §21.9;
4. current blocker/failure;
5. active PROCESSING;
6. OPEN continuation;
7. current document;
8. historical explicit selection.

Historical selection remains inspectable with exact current attention reachable. Unaccepted draft stays within current stage Dialogue; only accepted settlement, processing, stale authority or genuine recovery fences conflicting actions. Normal linked continuation projects processing, not human Continue.

Run/provider plumbing is not a parallel primary information block. The Dialogue surface partitions the same ordered RunEvent chronology into three presentation planes:

1. **Conversation** — `AGENT_MESSAGE_FINAL`, `HUMAN_INPUT_REQUESTED`, `HUMAN_INPUT_RECEIVED`, rendered with approved Astryx Chat leaves;
2. **Agent activity** — coordinator-owned bounded `AGENT_ACTIVITY_RECORDED` observations, rendered as supporting activity rather than chat;
3. **Workflow/system** — proposals, conformance, completion/block/failure, evidence and other canonical workflow events.

`WorkbenchDialogue` owns that composition. On wide layouts it keeps a stable conversation region plus a bounded supporting-activity region and an anchored composer. The supporting region accepts chronology through `activity` and optional related-resource content through `relatedMaterial`; Dialogue owns their bounded layout and the related-material heading. Medium/narrow layouts recompose activity subordinately without creating another navigation rail or hiding the conversation/composer. Provider session id, baseline/context hash and ordinary provider-process status remain inside the selected WorkItem's explicit Context inspection. A provider admission/failure appears in primary only as the canonical human-facing blocker/failure.

A free-form composer is rendered only for OPEN interaction backed by a visible substantive agent message from that turn. An exact required-input question is itself the reply anchor.

### 9.2 Readiness

Readiness defaults to verdict/findings/package material, not the latest generic Run.

Only an actual REQUIRED_INPUT interaction temporarily owns the primary action.

### 9.3 Execution

Historical task selection is presentation state only.

The Workbench derives current execution attention independently and renders it above/adjacent to the detail. Resume is attached to the exact selected current blocked task under P6 §18, independently of aggregate attention/status.

The existing scheduler automatically admits signed tasks and QA requests. Workbench renders actual processing and exact task-local recovery, not a normal Start task or global tick control.

## 10. Workflow feedback ownership

Each workflow mutation has exactly one visible feedback owner.

- Start/Retry/Resume/Cancel/proposal/sign-off errors belong to the workflow material that owns that command.
- composer input errors belong to the composer.
- the parent Activity surface does not repeat the same composer mutation error.
- current blockers are not copied into multiple equal-weight banners.
- the current closed Workbench grammar has no separate Toast feedback path; workflow feedback remains in the owning `WorkbenchNotice`/`WorkbenchStatus`/material surface, and adding a transient Toast mechanic requires DESIGN authority rather than feature-local use.

This directly removes the current duplicated `Workflow action failed` rendering between Activity workspace and composer.

## 11. Contract dependency

`GW-DOC-CANONICAL-CONTRACTS` owns Run/event grammar, command admission, publication, recovery, transport and persistence. This component architecture consumes those canonical values for read-only projection and action dispatch; it adds no competing domain, HTTP or storage contract.

## 12. Existing module consequences

### `src/core/lifecycle.ts`

Extend the existing browser-safe owner with the complete closed workflow language:

- corrected source-change transition and the exhaustive §4.9 transition-cause mapping;
- complete WorkItem transition helpers needed by the P3 diagram;
- STAGE Run interaction and exact required-input derivation/admission;
- STAGE turn-grammar validation;
- lifecycle-proposal admission plus `NONE | PENDING | ADOPTION_IN_PROGRESS` derivation;
- reached-stage/reach-state derivation that explicitly excludes ArtifactRef-only reach;
- proposal-aware STAGE cancellation admission;
- pure lifecycle-material presentation derivation for Draft / Updated — validation required / Current / Stale / Historical / Signed & locked;
- material-currentness normalization from existing typed canonical freshness/diagnostic results;
- execution-owner and current-candidate validation-boundary derivation;
- recovery-disposition derivation using existing bounded execution policy/history;
- canonical-observation coherence detection over the loaded canonical facts;
- closed current-attention derivation;
- the sole ten-stage workflow-rail projection.

These are pure functions over canonical types/facts. No Zod schema, transport/persistence model, browser store or generic aggregate `WorkflowState` is added for any derived decision.

### `src/core/execution.ts`

Retain post-signoff task/provider-role admission and bounded automatic repair/replacement policy as the sole execution-policy owner. It does not become the Workbench state owner or export a competing attention/rail/status vocabulary. The Workbench observes automatic execution work through the canonical task/Run/RunEvent facts that this owner produces; `lifecycle.ts` derives only the closed operator-facing recovery/execution projections from those facts.

### `src/daemon/runtime.ts`

Add only the process-local per-WorkItem operator-mutation guard state/helper required by §5.1. It remains ephemeral synchronization and does not become canonical workflow state or a queued job system.

### `src/daemon/work-item-source.ts`

Separate inspection from explicit reconciliation and remove read-path application of source plans.

### `src/daemon/authority.ts`

Separate query inspection from ArtifactRef materialization, remove lifecycle mutation from sign-off-package reads, and keep stage/sign-off command materialization explicit.

`currentLifecycleArtifacts` enumerates already-persisted current lifecycle-role snapshots independently of Run history and proves their repository bytes still match. It never creates a snapshot on GET. This allows reconciled repository drafts to remain visible while reached-history derivation stays independent.

### `src/daemon/stage.ts`

Own async STAGE-turn orchestration, complete-batch finalization, transactional input admission, current-stage proposal disposition and cancel-safe finalization. Recheck proposal-aware Cancel at the daemon mutation boundary, consume the complete producer grammar from the shell, and record bounded Order-admission diagnostic evidence before failing a provider-successful but semantically rejected turn.

### `src/daemon/run.ts`

Retain the existing RunEvent append/evidence/provider-diagnostics ownership. Add one per-provider-turn `createAgentActivityRecorder(runtime, runId)` closure that owns only ephemeral count/dedup state, admits at most the canonical 32 bounded activity payloads and appends them through the existing RunEvent path. The same owner writes bounded Order STAGE-batch-admission diagnostic evidence when `stage.ts` requests it. No activity table/store or parallel event owner is added.

### `src/shell/opencode.ts`

Retain all provider-native V2 shapes. Extend the existing shell boundary with best-effort live activity observation plus terminal `session.context` reconciliation. `invokeProvider` receives only a daemon-supplied typed activity callback over the canonical `AGENT_ACTIVITY_RECORDED` payload; provider-native event/tool shapes are normalized/allowlisted/redacted before that callback and never cross into daemon/browser state.

### `src/daemon/execution.ts` / `src/daemon/coordinator.ts`

Automatic current-task admission and refill use GW-DOC-CANONICAL-CONTRACTS §23 and the existing post-signoff task/Run reaction loop. No routine manual WorkItem/task Start command. Resume consumes P6 §18's exact current-owner admission; it does not reconcile source implicitly. Every lifecycle return remains routed through core lifecycle policy.

### `ui/src/ActivityWorkspace.tsx` / dialogue adapters

Split RunEvent presentation into conversation, agent activity and workflow/system planes while retaining one RunEvent source/query. `WorkbenchDialogue` owns stable chat/activity/composer geometry and uses the approved Astryx Chat leaves only for the human/agent transcript.

### `ui/src/ExecutionWorkspace.tsx`

Replace the task-local `api.tick` mutation with the exact current WorkItem/task start command. Current execution ownership remains derived before selection; historical selection cannot change the submitted command target.

### UI query/state ownership

`App.tsx` owns application destination, queue/global queries and the **dedicated selected-WorkItem canonical query** because it is the common ancestor of the WorkItem primary workspace and Context. The queue-list row is never reused as the current selected-WorkItem observation.

Required additions are the existing canonical boundary only:

- `api.getWorkItem(workItemId)` over `GET /api/work-items/:workItemId`;
- `workbenchQueryKeys.workItem(workItemId)`;
- selected-item polling/refetch under the §7 convergence rules.

No aggregate workflow DTO/query is introduced.

`WorkItemWorkspace.tsx` composes the selected WorkItem with the subordinate canonical workflow collections required by the active workspace:

- Run list;
- current lifecycle ArtifactRefs;
- ExecutionTasks when applicable;
- source diagnostics/currentness needed by the current workspace;
- sign-off package when applicable.

Those existing canonical values are passed into step surfaces for workflow decisions. A child may subscribe to an already-canonical shared TanStack query key solely for read-only secondary/detail presentation, but it may not become another workflow-policy/current-attention/action owner.

In particular:

- `StageRunMaterial` receives the parent Run list/current Run decision and owns only the selected RunEvent detail query;
- `ExecutionWorkspace` receives parent task/Run/artifact collections and owns only selected RunEvent/evidence detail;
- `SignoffReview` receives parent package/artifact/task state;
- `WorkItemContext` may read shared canonical detail for technical display, but it never derives blocker/action/current-attention semantics and never owns mutation invalidation.

Workflow mutations use one shared WorkItem-observation invalidation/refetch function over the canonical query keys. Individual child components do not carry divergent copies of the "refresh WorkItem after mutation" key set.

### UI policy/presentation ownership

`workbench-presentation.ts` remains pure material/presentation resolution but consumes the core reached/interaction/current-attention policy instead of stage ordinal or `Run.status` heuristics.

Explicit historical selection is presentation state only and is never used as the source of current blocker/action ownership.

`ActivityWorkspace.tsx` / `ActivityComposer.tsx` consume the shared canonical interaction/admission decision under GW-DOC-CANONICAL-CONTRACTS §§10–11.1/18 and GW-DOC-WORKBENCH-UX-V2 §6; render the current draft and admitted dialogue together, including exact question identity. No component-owned admission rule; mutation error ownership is singular.

### Required same-layer UI decomposition

Current implementation evidence shows that `WorkItemWorkspace.tsx` contains several independently testable present responsibilities. P7 therefore performs the minimum architecture-preserving split rather than continuing to grow that catch-all.

The target ownership is:

- `WorkItemWorkspace.tsx` — selected WorkItem workflow composition, subordinate canonical queries, dirty-buffer selection guard and step dispatch;
- `WorkItemIdentityRow.tsx` — pure WorkItem adapter over `WorkbenchIdentity`; title/editor/Context/Archive state and mutation handlers remain in its parent and the primitive renders as a compact in-toolbar grouping, never a separate three-column band;
- `WorkflowRail.tsx` — pure adapter from the canonical `deriveWorkflowRail(...)` projection into `WorkbenchRail`; it owns labels/accessibility wiring only and contains no reach/current-marker policy;
- `WorkflowStepFrame.tsx` / `WorkflowMaterialSelector.tsx` — required absent; their generic workflow-summary/material-selection responsibilities are superseded and may not be recreated under another name;
- `ActivityWorkspace.tsx` / `ActivityComposer.tsx` — dialogue content/admitted-interaction adapters over `WorkbenchDialogue`; transcript/composer geometry remains primitive-owned;
- `RunEventTimeline.tsx` — RunEvent presentation adapter over `WorkbenchTimeline`;
- Queue/Settings/Create/Account renderers remain cohesive feature/service adapters, but all structure/forms/status/notices/tables/overlays resolve through the §8.12 primitives and §8.17 matrix.

This is not a new UI framework or controller layer. These modules remain ordinary functional React composition over canonical typed data and callbacks. Establish actual semantic ownership and acyclic compiler-resolved dependency direction for necessary new modules in the same change and independently review the affected closure; no source registration or topology sensor applies.

### UI structural components

`WorkItemIdentityRow.tsx` becomes a thin adapter over `WorkbenchIdentity`; feature CSS no longer owns the identity grid.

`WorkflowStepFrame.tsx`, `WorkflowStepSummary`, `WorkflowStepIndex`, `PrimaryMaterialFrame` and `WorkflowMaterialSelector.tsx` are deleted and remain absent. There is no compatibility replacement. Pre-signoff screen owners select Document/Dialogue/Review/Evidence/State directly from canonical material/interaction state; supporting attempts/upstream material use only the specifically authorized subordinate resource/timeline/action treatment. Active/historical dialogue uses `WorkbenchDialogue`; feature code supplies transcript/composer content but does not own anchored-composer geometry or responsive dialogue mechanics.

Proposal, Readiness and Approval map into `WorkbenchReview`; they do not reuse a generic side-index simply because documents/tasks exist. Supporting package/history access uses the Review interaction’s explicit `WorkbenchResourceList`/Action treatment; exact technical identity routes through selected WorkItem Context/Evidence. `WorkbenchDisclosure` remains limited to specifically named same-task semantic expansion and is not a Review material-navigation or technical-inspection owner.

Implementation maps into `WorkbenchMasterDetail`; feature code does not create its own persistent grid columns.

`WorkbenchAppShell` owns application-global toolbar/topology, including the selected WorkItem's portal-hosted identity; `WorkbenchWorkItemShell` owns only the selected WorkItem's rail/primary/Context placement and consumes the single responsive-class owner. `WorkbenchContextPanel` owns only the Context body/close affordance. `WorkItemWorkspace.tsx` owns the Context open/close boolean and supplies a true toggle. No deleted `WorkbenchLayout` responsibility survives as a hidden compatibility owner.

Dirty/destructive navigation confirmation uses `WorkbenchConfirmation`; the navigation guard owns the policy/state while the primitive owns modal interaction mechanics.

Queue uses `WorkbenchTable` and `WorkbenchNotice`; Create WorkItem uses `WorkbenchTaskPanel -> WorkbenchForm` plus field-owning Astryx controls (or `WorkbenchField` only where required); Installation Settings and Project configuration use the same field grammar inside `WorkbenchSettingsLayout`; account utility entry uses navigation-only `WorkbenchUtilityLink`.

### UI attention/presentation cleanup

The current `Supporting context` disclosure is removed from the leading primary position in pre-signoff activity/document surfaces and is represented only through the interaction-specific subordinate resource/timeline/action access defined in §8.5; no generic material selector or disclosure lane is created.

The current prominent `OpenCode session` block in `ActivityWorkspace` is removed from primary composition. Canonical workflow interaction state owns the visible status; provider diagnostics remain Context/Evidence-owned unless their human-readable condition is the active blocker.

The owning interaction renders at most one current mutation action at a time, using §4.10's recovery selection/confirmation when applicable. Suppress generic Start and inapplicable input at linked recovery; no deleted workflow-summary owner may be recreated to arbitrate actions.

Implementation validation presentation is sparse/current-state-first as defined in §8.8; a full empty V0–V7 matrix is not rendered before validation begins.

### UI CSS

`theme.css` is remediated exactly under `GW-DOC-WORKBENCH-THEME-V1`. Duplicate/dead layout and feature-local visual systems are removed. Primitive selectors own all recurring structure/mechanics; specialist content selectors consume only canonical theme roles. Feature/service selectors may not establish a competing component/theme language or alternate structural breakpoints.

No production class/service/repository/controller/DTO/mapper module is introduced.

### Structural remediation boundary

The current Workbench implementation is evidence of the failure modes described by this design; it is **not** the structural or visual baseline that P7 incrementally patches into compliance.

P7 must perform an architecture-preserving **re-composition** around the canonical owners and visual language above. This is not a later cosmetic pass: `GW-DOC-WORKBENCH-THEME-V1` theme/style authority and §8.12 primitive ownership are part of the architecture that every migrated renderer must consume.

#### Required replacement order

The implementation sequence is structurally ordered:

1. establish the closed lifecycle transition-cause and derived workflow-state/rail language in the existing browser-safe `src/core/lifecycle.ts` owner;
2. establish the dedicated selected-WorkItem canonical observation and one shared mutation-refetch boundary;
3. make current attention/recovery/execution ownership and rail projection independent from historical inspection state;
4. reduce the generic workflow frame to summary/current-attention + primary material only;
5. establish the `GW-DOC-WORKBENCH-THEME-V1` semantic token/style system and complete §8.12 primitive set, including application services (Queue/Create/Settings), forms, semantic status/notices, tables/timeline, task panel and confirmation;
6. migrate every renderer in §8.17 onto its exact §8.15 primitive composition and approved §8.19 leaves;
7. perform the required same-layer component decomposition in §12 UI ownership above;
8. remove superseded generic side-index/layout, raw feature control/status/overlay styling, ad-hoc visual values and duplicate/dead CSS systems;
9. tune only within the already-defined token/component language; do not invent visual values locally;
10. certify state, renderer coverage, visual language, theme parity and geometry permanently through §14.

A lower step must not compensate for a missing higher step.

#### Existing mechanisms that are removed, not patched

The following current mechanisms are superseded and must disappear from the compliant implementation:

- content-count-driven `meaningfulObjectCount >= 2` selection of a persistent step rail;
- the complete generic `WorkflowStepFrame` / `WorkflowStepSummary` / `WorkflowStepIndex` / `PrimaryMaterialFrame` composition family;
- the generic `WorkflowMaterialSelector` heterogeneous Run/document/proposal/evidence adapter;
- use of the queue-list WorkItem snapshot as the selected WorkItem's current canonical observation;
- ordinal `selectedStage < currentStage` reached-history logic;
- `Run.status`-only human-input/continuation admission;
- explicit historical ExecutionTask selection as current-attention ownership;
- child-local divergent WorkItem workflow invalidation sets;
- simultaneous generic Start plus Retry/Resume for one current stage;
- simultaneous proposal disposition plus free-form continuation;
- a wide Context control that can open but not explicitly close/toggle;
- competing Workbench structural breakpoint authorities;
- duplicate/unused structural CSS systems that preserve the old layout topology;
- feature-styled native buttons/inputs/selects/textareas outside the §8.12 form/action primitives;
- direct feature/service Drawer/AlertDialog/Dialog or semantic Badge ownership where §8.12 owns the mechanic;
- raw feature-level hex/rgb/hsl/color-mix semantic colors and ad-hoc fractional spacing/type scales;
- feature-specific table, timeline, status, notice, settings-navigation or account-trigger visual grammars.

Removal means deleting the old structural responsibility and its obsolete selectors/branches once the new owner exists. Leaving the old mechanism in place behind CSS overrides, hidden DOM, an always-false branch, a compatibility wrapper or an additional synchronization effect is not compliant.

#### Prohibited remediation patterns

P7 must not solve these failures by:

- adding another local boolean to decide whether a rail/header/panel should exist;
- adding CSS specificity/override rules around the existing conditional layout;
- adding another responsive breakpoint to compensate for compressed content;
- adding a UI service/controller/store/view-model/DTO that mirrors canonical workflow state;
- adding `useEffect` synchronization between competing workflow-state derivations;
- adding duplicate queries whose purpose is to reconcile disagreement between UI owners;
- weakening or deleting browser assertions that expose geometry, action-ownership or state-convergence defects;
- retaining two composition systems and selecting between them by stage/status/content count;
- preserving a removed design-bearing API through deprecated props, translation adapters, compatibility wrappers, hidden DOM, feature flags, always-false branches or CSS shims;
- widening a primitive API because a legacy consumer no longer compiles after the superseded responsibility is removed.

If implementation discovers that the target ownership/topology in §§4–12 cannot be realized without changing canonical state meaning, public contracts or dependency direction, execution returns to DESIGN. It does not invent an implementation-layer workaround.

#### Definition of structural completion

The UI remediation is structurally complete only when all of the following are true before cosmetic acceptance is considered:

- one browser-safe pure lifecycle owner determines every stage/status/outcome mutation and every reach/interaction/proposal/currentness/execution/recovery/coherence/current-attention/rail derivation through separate closed function families;
- one selected-WorkItem query owns current WorkItem observation;
- one current attention/recovery owner exists for every state;
- one outer Workbench topology exists;
- each interaction class has exactly the composition defined in §8;
- the generic frame cannot create a persistent side service;
- historical inspection cannot become current-attention authority;
- Context and responsive behavior have one owner;
- obsolete competing layout code/CSS has been deleted;
- changed production consumers preserve those ownership boundaries.

## 13. Technical requirements

### GW-TR-082-WORKFLOW-TRANSITION-KERNEL

**Realizes:** `GW-FR-200-CANONICAL-WORKFLOW-OBSERVATION`, `GW-FR-202-ATOMIC-COMMAND-OUTCOME`, `GW-FR-205-MONOTONIC-REACH-HISTORY`, `GW-FR-211-READINESS-RETURN-CONTINUITY`, `GW-FR-212-APPROVAL-PURITY-AND-CURRENTNESS`, `GW-FR-228-FUNCTIONAL-STATE-TRANSITION-CLOSURE`.

**Required behavior:** every WorkItem stage/status/outcome mutation is produced by `src/core/lifecycle.ts` from canonical current state plus exactly one closed §4.9 semantic transition cause; daemon modules do not invent alternate lifecycle transitions or assign lifecycle tuples directly.

**Acceptance:** every row of the P3 cross-step transition table maps to one semantic cause and one core policy result; every lifecycle-mutating production call site is traceable to that cause language and unlisted causes/state combinations reject.

### GW-TR-083-STAGE-RUN-INTERACTION-DERIVATION

**Realizes:** `GW-FR-203-SERIALIZED-RUN-TURNS`, `GW-FR-204-EXACT-HUMAN-INPUT-OWNERSHIP`, `GW-FR-220-PRESIGNOFF-CONTINUITY`, `GW-FR-229-PROVIDER-TURN-CONTROL-EXCLUSIVITY`.

**Required behavior:** PROCESSING / OPEN / REQUIRED_INPUT / CLOSED is derived purely from canonical Run + RunEvents and shared by daemon admission and browser presentation; no persisted turn-state field or browser heuristic based only on `Run.status` exists.

**Acceptance:** the same canonical event history always yields the same interaction decision in core, daemon and UI tests.

### GW-TR-084-STAGE-TURN-BATCH-ATOMICITY

**Realizes:** `GW-FR-202-ATOMIC-COMMAND-OUTCOME`, `GW-FR-203-SERIALIZED-RUN-TURNS`, `GW-FR-207-PROPOSAL-AUTHORITY-BOUNDARY`, `GW-FR-210-ASYNC-WORKFLOW-CONVERGENCE`, `GW-FR-229-PROVIDER-TURN-CONTROL-EXCLUSIVITY`.

**Required behavior:** one complete non-empty STAGE provider-result batch is validated for role/turn/proposal invariants before persistence and is committed with its coordinator reaction atomically when no filesystem effect intervenes.

**Acceptance:** no reader can observe a partial provider-result batch or a provider control event without its corresponding Run/WorkItem reaction.

### GW-TR-085-OBSERVATIONAL-QUERY-BOUNDARY

**Realizes:** `GW-FR-201-OBSERVATIONAL-READS`, `GW-FR-212-APPROVAL-PURITY-AND-CURRENTNESS`.

**Required behavior:** every GET/query is workflow-state and repository-byte read-only; source reconciliation, ArtifactRef materialization and lifecycle return happen only through explicit mutations.

**Acceptance:** stale source/lifecycle/sign-off reads leave SQLite and repository bytes unchanged.

### GW-TR-086-COMMAND-COMMIT-RECHECK

**Realizes:** `GW-FR-202-ATOMIC-COMMAND-OUTCOME`, `GW-FR-204-EXACT-HUMAN-INPUT-OWNERSHIP`, `GW-FR-207-PROPOSAL-AUTHORITY-BOUNDARY`, `GW-FR-208-ACTIVE-RUN-AUTHORITY-EXCLUSION`, `GW-FR-209-SOURCE-BLOCKER-ADMISSION`.

**Required behavior:** operator workflow commands acquire the process-local per-WorkItem mutation guard across their full effect, and every command that crosses an `await` before persistence reloads canonical DB state and repeats all DB-decidable admission checks inside its final transaction; expected-hash/durable-intent rules remain the filesystem concurrency boundary.

**Acceptance:** concurrent operator Start/Input/Cancel/Save/Adopt/Sign-off/Resume commands for one WorkItem cannot overlap their mutation effects; background provider-finalize/Cancel races produce one transactional winner and cannot overwrite the winning transition.

### GW-TR-087-MONOTONIC-REACHED-HISTORY-DERIVATION

**Realizes:** `GW-FR-205-MONOTONIC-REACH-HISTORY`, `GW-FR-211-READINESS-RETURN-CONTINUITY`, `GW-FR-224-TERMINAL-RESULT-PRIMACY`.

**Required behavior:** reached workflow steps are derived from canonical WorkItem/Run/RunEvent/ExecutionTask entry evidence and remain reached after upstream returns; current-stage ordinal and lifecycle ArtifactRef existence are never history algorithms. Repository draft ArtifactRefs remain material evidence only.

**Acceptance:** R3/execution returns preserve previously reached downstream steps, while an R1-terminal investigation/audit does not fabricate later reached stages.

### GW-TR-088-ASYNC-BROWSER-CONVERGENCE

**Realizes:** `GW-FR-200-CANONICAL-WORKFLOW-OBSERVATION`, `GW-FR-210-ASYNC-WORKFLOW-CONVERGENCE`, `GW-FR-226-WORKFLOW-CRITICAL-FEEDBACK`.

**Required behavior:** while Runs are active the selected WorkItem participates in polling; terminal Run observation performs final RunEvent drain plus affected canonical refetch, and mutation actions remain suppressed until controlling reactions are coherently observed.

**Acceptance:** stage completion/block/return appears without reload and final persisted events are not lost when polling stops.

### GW-TR-089-CURRENT-ATTENTION-OWNERSHIP

**Realizes:** `GW-FR-206-CURRENT-ATTENTION-PRECEDENCE`, `GW-FR-213-EXECUTION-BLOCKER-PRECEDENCE`, `GW-FR-221-READINESS-REVIEW-HIERARCHY`, `GW-FR-222-APPROVAL-REVIEW-HIERARCHY`, `GW-FR-223-IMPLEMENTATION-MASTER-DETAIL`, `GW-FR-226-WORKFLOW-CRITICAL-FEEDBACK`.

**Required behavior:** current attention and recovery are closed pure §4.8 projections independent of historical selection; exactly one inline surface owns each mutation error/blocker/recovery action and lower-precedence actions are suppressed.

**Acceptance:** every canonical state fixture resolves to exactly one CurrentAttention category and one RecoveryDisposition; historical Run/task selection cannot hide/change them, and the same mutation failure is not rendered by both parent workspace and child composer.

### GW-TR-090-STABLE-WORKBENCH-GEOMETRY

**Realizes:** `GW-FR-214-STABLE-WORKBENCH-GEOMETRY`, `GW-FR-215-STABLE-WORKFLOW-RAIL`, `GW-FR-216-NO-CONDITIONAL-PRESIGNOFF-RAIL`, `GW-FR-217-PRIMARY-INFORMATION-ECONOMY`, `GW-FR-218-SPACE-CLASS-CONSISTENCY`, `GW-FR-219-EXPLICIT-CONTEXT`, `GW-FR-220-PRESIGNOFF-CONTINUITY`, `GW-FR-221-READINESS-REVIEW-HIERARCHY`, `GW-FR-222-APPROVAL-REVIEW-HIERARCHY`, `GW-FR-223-IMPLEMENTATION-MASTER-DETAIL`, `GW-FR-224-TERMINAL-RESULT-PRIMACY`, `GW-FR-225-RESPONSIVE-SEMANTIC-CONTINUITY`.

**Required behavior:** workflow rail, pre-signoff material selection, Approval, Implementation master/detail and Context obey the stable spatial contracts in §8 without content-count/status-driven persistent column insertion or width changes.

**Acceptance:** at the same viewport and Context state, a pre-signoff step with one versus multiple attempts/documents has identical primary-surface x-position and width; Readiness/Approval do not acquire the generic side-index rail; Implementation master width is invariant across task/attempt state; workflow-cell widths are state-invariant; Context has an explicit close/toggle; only explicit Context and the single responsive-class transition alter structural columns. The superseded content-count side-index/generic-frame structural path is deleted rather than hidden or CSS-overridden.

### GW-TR-091-WORKFLOW-STATE-MACHINE-CERTIFICATION

**Realizes:** `GW-FR-227-CERTIFICATION-MATRIX`, `GW-FR-228-FUNCTIONAL-STATE-TRANSITION-CLOSURE`, `GW-FR-229-PROVIDER-TURN-CONTROL-EXCLUSIVITY`, `GW-FR-232-CLOSED-WORKFLOW-STATE-LANGUAGE`, `GW-FR-233-CANONICAL-WORKFLOW-RAIL-PROJECTION`.

**Required behavior:** implementation preserves canonical transitions, derived-state algebra, rail projection, turn grammar, proposal-adoption recovery, concurrency safety, read purity, async convergence and geometry invariants.

**Acceptance:** implementation rejects contradictory provider-turn combinations and preserves classified workflow state, observational GETs, singular workflow/rail ownership and evidence-derived history.

### GW-TR-092-STRUCTURAL-UI-PRIMITIVE-OWNERSHIP

**Realizes:** `GW-FR-214-STABLE-WORKBENCH-GEOMETRY`, `GW-FR-216-NO-CONDITIONAL-PRESIGNOFF-RAIL`, `GW-FR-218-SPACE-CLASS-CONSISTENCY`, `GW-FR-219-EXPLICIT-CONTEXT`, `GW-FR-221-READINESS-REVIEW-HIERARCHY`, `GW-FR-222-APPROVAL-REVIEW-HIERARCHY`, `GW-FR-223-IMPLEMENTATION-MASTER-DETAIL`, `GW-FR-225-RESPONSIVE-SEMANTIC-CONTINUITY`.

**Required behavior:** every persistent Workbench topology is produced by the structural subset of the closed screen-construction vocabulary in §8.12. Feature/workflow components map canonical state into those primitives and may not directly invent shell/identity/rail/surface/master/Context columns, responsive structural branches or content-count-selected layout modes.

**Acceptance:** architecture fitness proves Workbench feature surfaces do not import structural Astryx `Layout`/`Drawer` directly, do not call a feature-visible responsive-layout hook to choose structural markup, and do not own raw CSS selectors that recreate the primitive-owned outer topology, identity grid, persistent master/detail or Context/selector structural behavior.

### GW-TR-093-UI-PRIMITIVE-STATE-INDEPENDENCE

**Realizes:** `GW-FR-214-STABLE-WORKBENCH-GEOMETRY`, `GW-FR-217-PRIMARY-INFORMATION-ECONOMY`, `GW-FR-218-SPACE-CLASS-CONSISTENCY`, `GW-FR-226-WORKFLOW-CRITICAL-FEEDBACK`.

**Required behavior:** Workbench primitives are domain/query/policy blind and structural primitives are count-blind for topology. Their APIs expose only named constrained slots and fixed Workbench geometry/interaction responsibilities; they do not accept arbitrary sidebar/column/width/breakpoint/slot/mega-variant configuration that lets callers reconstruct a competing UI system.

**Acceptance:** adding/removing Run/document/task rows can change only rows/content inside the chosen primitive; it cannot select another persistent topology. Primitive modules contain no WorkItem/Run/lifecycle imports, TanStack Query ownership, current-attention policy or content-count structural branching.

### GW-TR-094-CLOSED-WORKBENCH-SCREEN-COMPOSITION

**Realizes:** `GW-FR-218-SPACE-CLASS-CONSISTENCY`, `GW-FR-220-PRESIGNOFF-CONTINUITY`, `GW-FR-221-READINESS-REVIEW-HIERARCHY`, `GW-FR-222-APPROVAL-REVIEW-HIERARCHY`, `GW-FR-223-IMPLEMENTATION-MASTER-DETAIL`, `GW-FR-225-RESPONSIVE-SEMANTIC-CONTINUITY`, `GW-FR-230-CLOSED-WORKBENCH-INTERACTION-GRAMMAR`.

**Required behavior:** every rendered Order Workbench service is built from the complete closed primitive vocabulary in §8.12 according to §8.15. Feature/content owners may supply domain content and §8.19 leaves inside primitive slots, but reusable Workbench structure/interaction/visual semantics remain primitive-owned. Semantic slots retain their declared meaning: `WorkbenchSurface.attention` is optional and may contain only the interaction class's genuine current-attention composition.

**Acceptance:** architecture fitness rejects bypass of shell/toolbar/utility/identity/rail/surface/attention/form/selector/dialogue/review/master-detail/Context/task-panel/settings/status/notice/table/timeline/disclosure/confirmation mechanics, rejects undeclared screen grammars, rejects a primary interaction composition nested inside another primary composition, rejects use of the optional attention slot as a generic heading/top-content slot, and additionally rejects generic local Technical-details/Supporting-material-history disclosure owners, adjacent/nested disclosure stacks, TaskPanel implementations without header/body/footer action ownership, and Markdown editor compositions that insert unrelated bands between controls and canvas. Queue/Review/Evidence/Terminal-result renderers must remain free of an outer attention band unless P3 is explicitly amended to give that interaction class such ownership. Review verdict/currentness, ordered `WorkbenchReviewSection` content and decisions remain inside `WorkbenchReview`, with no arbitrary body hierarchy; Proposal Review, Readiness and Approval may not be wrapped in `WorkflowStepFrame -> WorkbenchSurface -> WorkbenchAttention`. Any new primitive requires DESIGN authority plus permanent fitness coverage.

### GW-TR-095-WORKBENCH-RENDERER-COVERAGE

**Realizes:** `GW-FR-230-CLOSED-WORKBENCH-INTERACTION-GRAMMAR`, `GW-FR-231-CANONICAL-WORKBENCH-VISUAL-LANGUAGE`.

**Required behavior:** every production UI renderer is classified in §8.17 (or its canonical successor) and resolves completely to §8.12 primitives plus explicitly approved §8.19 leaves/specialist renderers. Non-rendering modules are explicitly excluded rather than silently omitted.

**Acceptance:** adding a production TSX renderer without a registered composition fails architecture fitness; every baseline renderer in §8.17 is migrated without retaining a parallel feature-owned grammar.

### GW-TR-096-CANONICAL-WORKBENCH-VISUAL-LANGUAGE

**Realizes:** `GW-FR-217-PRIMARY-INFORMATION-ECONOMY`, `GW-FR-218-SPACE-CLASS-CONSISTENCY`, `GW-FR-225-RESPONSIVE-SEMANTIC-CONTINUITY`, `GW-FR-226-WORKFLOW-CRITICAL-FEEDBACK`, `GW-FR-231-CANONICAL-WORKBENCH-VISUAL-LANGUAGE`, `GW-FR-234-UNIFIED-WORKBENCH-COMPONENT-PRESENTATION`, `GW-FR-235-GLOBAL-THEME-PARITY`.

**Required behavior:** every closed §8.12 primitive and §8.19 approved leaf/specialist consumes the canonical visual/theme language owned by `GW-DOC-WORKBENCH-THEME-V1`; feature/service adapters cannot recreate primitive styling or bypass the canonical theme owner.

**Acceptance:** renderer coverage plus theme/component-parity fitness proves one visual language across all services and themes; technical inspection resolves through the singular Context/Settings-diagnostics owners; modal anatomy and editor-toolbar composition are invariant across consumers; a new component responsibility, disclosure lane or visual role cannot be introduced in feature/P7 code without the owning P4 authority being amended.

### GW-TR-097-CLOSED-WORKFLOW-STATE-ALGEBRA

**Realizes:** `GW-FR-200-CANONICAL-WORKFLOW-OBSERVATION`, `GW-FR-206-CURRENT-ATTENTION-PRECEDENCE`, `GW-FR-210-ASYNC-WORKFLOW-CONVERGENCE`, `GW-FR-213-EXECUTION-BLOCKER-PRECEDENCE`, `GW-FR-228-FUNCTIONAL-STATE-TRANSITION-CLOSURE`, `GW-FR-232-CLOSED-WORKFLOW-STATE-LANGUAGE`.

**Required behavior:** the existing browser-safe `src/core/lifecycle.ts` owner contains the complete §4.8 read-only decision algebra and §4.9 lifecycle mutation-cause semantics as separate pure function families over canonical P6 facts. No feature/daemon/UI module creates another workflow status, attention/recovery category, execution owner, currentness rule, coherence rule or lifecycle transition table.

**Acceptance:** exhaustive pure tests cover every union variant and invalid/contradictory histories fail closed; architecture fitness rejects parallel workflow-state derivation outside `src/core/lifecycle.ts` and rejects persistence/transport/browser-store representations of these derived values.

### GW-TR-098-CANONICAL-WORKFLOW-RAIL-PROJECTION

**Realizes:** `GW-FR-205-MONOTONIC-REACH-HISTORY`, `GW-FR-206-CURRENT-ATTENTION-PRECEDENCE`, `GW-FR-215-STABLE-WORKFLOW-RAIL`, `GW-FR-224-TERMINAL-RESULT-PRIMACY`, `GW-FR-233-CANONICAL-WORKFLOW-RAIL-PROJECTION`.

**Required behavior:** one pure `deriveWorkflowRail` projection produces all ten ordered rail states from canonical reach/current-attention/recovery facts plus presentation-local selection. UI code may format but cannot reinterpret reach/current markers; rail output is never consumed by command admission.

**Acceptance:** fixtures covering forward progress, R3/execution return, required input, proposal decision/adoption, processing, block/recovery, stale authority and completion produce exactly one CURRENT item and exactly one current-stage marker; historical/unreached items never carry current operational markers.


### GW-TR-103-ASTRYX-FOUNDATION-CONFORMANCE

**Realizes:** `GW-FR-230-CLOSED-WORKBENCH-INTERACTION-GRAMMAR`, `GW-FR-231-CANONICAL-WORKBENCH-VISUAL-LANGUAGE`, `GW-FR-234-UNIFIED-WORKBENCH-COMPONENT-PRESENTATION`, `GW-FR-235-GLOBAL-THEME-PARITY`.

**Required behavior:** every Order-owned primitive follows §8.12.1 against the exact pinned Astryx contract recorded in `GW-DOC-EXTERNAL-FACTS`: a suitable Astryx component owns its low-level interaction/accessibility/state/theme mechanics, Order owns the narrower product-semantic wrapper/composition, and supported props/public tokens are exhausted before custom CSS or raw mechanics.

**Acceptance:** implementation follows the primitive-to-foundation mapping without feature bypass, raw reimplementation of a suitable foundation mechanic, private/internal Astryx selector/token dependencies, Button-for-navigation misuse, nested/incorrect modal-drawer patterns, Field double-wrapping, multiple-primary-command views, badge saturation, feature-selected overlay substitution for `WorkbenchSelector`, or misuse of SegmentedControl/Stepper for the ten-stage workflow rail. Intentional Order divergences in §8.12.1 remain explicit.


## 14. Implementation boundary assessment

Assessment consumes `GW-DOC-VALIDATION-STANDARD`; Order repository agent permission and execution consume `GW-DOC-AGENT-OPERATING-RULES`.

### 14.1 Core transition matrix

The canonical transition relation is owned by:

- `GW-DOC-WORK-LIFECYCLE §2.2`;
- `GW-DOC-WORKBENCH-UX-V2 §21.1-§21.8`.

For each admitted state/event pair, implementation produces exactly one lawful transition or explicit rejection.

Unlisted transitions remain rejected.

### 14.2 Turn grammar

The existing pure admission owner handles contradictory controlling events, duplicate input requests, empty batches, proposal/control coexistence, qualified §11.2 proposal-role applicability, supersession, and required-input idempotence. Repair consent is nonproductive across interaction, feedback, trigger and recovery consumers. A correction targets the actual affected admission behavior.

### 14.3 Concurrency

The existing transaction and admission owners arbitrate competing:

- Start/Start;
- Input/Input;
- Input/Cancel;
- provider-finalize/Cancel;
- Save/Start;
- Adopt/Input;
- Sign-off/upstream mutation;
- Resume/currentness change.

Exactly one admissible transition wins; the loser does not overwrite canonical state.

### 14.4 Read purity

GET/query boundaries remain observational and must not mutate SQLite or repository bytes.

This includes source, lifecycle-artifact and signoff-package reads in stale/drifted conditions.

### 14.5 Browser behavior

Implementation satisfies the functional obligations in `GW-DOC-WORKBENCH-UX-V2 §23`, including:

- asynchronous next-stage orientation without reload;
- final event drain;
- required-input exactness;
- history across R3/execution return;
- current blocker dominance over historical selection;
- proposal adoption remains ADOPTION_IN_PROGRESS across interruption until exact reconciliation/disposition;
- observation coherence suppresses mutation controls while dependent canonical facts converge;
- deterministic execution owner/validation boundary independent of historical selection;
- one feedback owner;
- stable workflow rail geometry and exact READY/PROCESSING/ACTION_REQUIRED/BLOCKED/STALE/COMPLETE marker projection;
- no conditional pre-signoff rail;
- stable Implementation master width;
- Readiness/Approval review hierarchy without generic side-index dominance;
- explicit open **and close** Context behavior;
- merged toolbar with one WorkItem title/editor, Context/Archive and global utilities without a second identity row, and ten independently accessible stage Inspect/admitted-command targets;
- Dialogue transcript/composer geometry remains stable across active/historical state and wide/medium/narrow recomposition; absence of an admissible composer does not create another screen topology;
- dirty/destructive confirmation uses one accessible modal mechanic with focus return and leaves the underlying primary screen mounted;
- every P3 primary interaction class and auxiliary class is exercised through its §8.15 canonical primitive composition;
- Queue, Create WorkItem and Settings exercise their canonical service compositions rather than bespoke screen grammars;
- Light/Dark/System behavior follows `GW-DOC-WORKBENCH-THEME-V1`, preserving normal/current/selected/info/success/warning/danger/focus meaning;
- form labels/help/errors, status/notices, operational tables, timeline rows, disclosure and task-panel/confirmation interaction are visually and keyboard consistent across representative services;
- Astryx-backed primitives preserve the pinned foundation behavior: one primary action, focus-retaining loading/disabled actions, correct field ownership, visible Drawer close/focus return, Dialog form-dismissal safety, AlertDialog pending-action behavior, sparse Badge use and non-duplicated Banner announcements;
- the lifecycle rail uses its canonical interaction and exposes all ten stages accessibly;
- one true page/WorkItem `h1` and subordinate headings through `WorkbenchSectionHeader` with an explicit semantic level, preserving typography/readable measures, density and focus indicators under `GW-DOC-WORKBENCH-THEME-V1` at wide/medium/narrow widths;
- responsive continuity with no page-level horizontal overflow for current action/identity.

### 14.6 Architecture fitness

Workbench architecture fitness is established by compiler-resolved dependency review and independent semantic review against the functional pyramid. A physical source arrangement, module registration, import allowlist or source-location assertion is an implementation decision, not an architectural invariant, and no source-topology sensor applies. Verification material bound by an Approval is immutable under that Approval and may not be weakened merely to make a candidate pass. Verification must reject omissions or bypasses of genuinely required contracts rather than assert that a file or selector exists; a historical internal source inventory is not such a contract.

Independent semantic review establishes:

- no new DTO/view-model/domain-copy family;
- no browser workflow store;
- UI workflow policy imports only the authorized browser-safe core lifecycle owner;
- daemon/UI modules do not implement a second stage-order/transition table or workflow-state/recovery/attention/rail classifier;
- no persisted/transport/browser-store `WorkflowState`/rail-state/view-model family exists;
- lifecycle-mutating daemon call sites route through the closed §4.9 transition-cause owner rather than assigning stage/status/outcome ad hoc;
- rail reach/current-marker semantics are referenced only from the authorized `deriveWorkflowRail` projection; UI adapters do not recalculate them;
- GET handlers cannot call known reconcile/materialization mutation functions;
- ordinal reached-history comparison is absent from production Workbench code;
- the generic `WorkflowStepFrame` / `WorkflowStepSummary` / `WorkflowStepIndex` / `PrimaryMaterialFrame` and `WorkflowMaterialSelector` owners are absent, and permanent fitness rejects any renamed/aliased equivalent or persistent generic side-index/material-navigation responsibility;
- one dedicated selected WorkItem query (not the queue list) owns current WorkItem observation; shared-query secondary consumers cannot become competing workflow-policy/current-attention owners;
- Workbench responsive structural breakpoints are singular/consistent across JS and CSS;
- Workbench feature/service renderers do not import foundation mechanics already owned by §8.12; the owning primitive is the only reusable bridge to `AppShell/Layout/Drawer/Dialog/AlertDialog/Button/IconButton/Banner/Badge/Table/List` mechanics, while explicitly approved field/content leaves remain allowed under §8.19;
- primitive implementations with a mapped Astryx substrate actually use that substrate/public API rather than recreating equivalent keyboard/focus/modal/field/loading/table/list behavior in raw HTML/CSS;
- production code does not depend on Astryx private `--_` variables, generated/internal class names or undocumented component internals;
- every required §8.12 primitive owner exists and no generic arbitrary-slot/layout mega-primitive replaces the closed vocabulary;
- every production TSX renderer is classified by the §8.17 registry; bootstrap/non-renderers are explicitly excluded;
- Workbench primitive modules are domain/query/policy blind and structural primitives contain no content-count topology branching;
- only closed primitive selectors establish persistent topology, identity grid, form/control grammar, anchored dialogue composer, Settings/task-panel/Context geometry, status/notice treatment, operational-table/timeline grammar and confirmation layout;
- §8.19 foundation leaves appear only inside their authorized primitive/specialist boundary;
- `GW-DOC-WORKBENCH-THEME-V1` fitness proves raw-value containment, complete token definitions, one foundation bridge, component parity and stylesheet ownership;
- specialist CodeMirror/Markdown/evidence renderers consume the canonical theme roles rather than an independent palette;
- obsolete competing Workbench layout/interaction/visual selectors are absent from production CSS.

## 15. Non-goals

This design does not authorize:

- a generic state-machine/workflow library;
- XState or equivalent dependency;
- a persisted reached-history table/set;
- a persisted provider-turn state field;
- a `WorkflowObservation` transport DTO;
- a browser Redux/Zustand/workflow state store;
- WebSocket/SSE/token streaming;
- a command/event bus;
- a global mutation queue/service or persisted mutation-lock model;
- compatibility behavior for the superseded Workbench implementation;
- redesign of OpenCode provider semantics unrelated to STAGE-turn admission/finalization.

The minimum implementation is to make the existing canonical state and event stream actually obey the P3 state machine and to make the Workbench derive from that state consistently.


## 16. Permanent Workbench closure constraints

This section records binding P4 consequences that remain invariant across releases. Release/campaign migration state, current-file dispositions and execution sequencing belong to the governed WorkItem DESIGN/PLAN/campaign artifacts and must not be projected into this canonical architecture owner.

### 16.1 Current attention survives historical/supporting selection

The canonical current-attention owner remains the pure resolver defined by `GW-TR-089-CURRENT-ATTENTION-OWNERSHIP`. Explicit workflow/document/history selection affects inspected material only.

When an explicit selection is not the current attention owner and current work genuinely requires human action, the selected interaction must preserve one concise visible signal containing the human-facing reason/question and a direct action to return to the exact current owner. Document may use its authorized optional `WorkbenchAttention`; Dialogue keeps current interaction state inside `WorkbenchDialogue` and uses only the explicitly authorized surrounding return treatment for historical inspection; Review remains a direct Review composition. No generic step-summary owner or status tuple is recreated. Selecting the return action changes only inspection selection; it does not invent workflow state.

The browser must not clear legitimate explicit selection merely because polling discovers new attention. It must also never make the new attention unreachable.

### 16.2 Durable-decision input presentation

For `HUMAN_INPUT_REQUESTED`:

- `INFORMATION` and `EVIDENCE` use the ordinary reply composer.
- `STAGE_CHOICE`, `AUTHORITY_DECISION` and `AUTHORITY_CONFLICT` remain replyable decision inputs, but the presentation explicitly states that the reply is not itself durable authority and that progression requires the owning governed artifact/proposal to be adopted.
- After such a reply the provider may prepare the existing artifact proposal; the Workbench continues to use the same proposal-review surface. No separate “decision” editor/state is introduced.

A new exact required-input request receives one focus transition keyed by its `RunEvent.id`. The focus owner is Order's existing dialogue/composer composition, not a feature-local effect. Because pinned Astryx `ChatComposer` exposes no public imperative input-focus contract, Order focuses the existing Workbench-owned composer region/container once with `preventScroll` where supported; normal keyboard/pointer interaction then owns focus. Polling/re-rendering with the same request id must not repeat the transition or steal focus.

### 16.3 Readiness, Approval, Settings and terminal result projections

- Readiness derives its dominant verdict from the latest applicable canonical R3 `STAGE_COMPLETED.completion.outcome`. Material maturity/currentness remains a separate supporting fact.
- A current sign-off package at `AWAITING_SIGNOFF` presents **Ready for sign-off** and **Current** before package hashes/technical identity. Stale/returned/historical states do not fabricate readiness.
- Settings keeps readiness/meaning/actions primary. Exact Git roots, document roots, endpoint/transport identity and model-list source are technical details except where the active Add/Move/configuration task requires that exact value.
- Terminal result uses explicit product-language mapping. `CANDIDATE_DONE` renders **Verified candidate**; other WorkOutcome values use their canonical product-facing labels rather than prettified internal enum names.

### 16.4 Queue/Create/documentation Git projection

- Create renders **Concerns**, not “Concern IDs”.
- Linked remediation fixes Project to the parent project and does not render an editable cross-project selector.
- App-level queue state owns archive inclusion, project and search filtering as one derivation before rows reach `WorkItemQueue`. Show archived exposes the existing exact WorkItem route as well as the admitted Restore action. The marker governs queue inclusion, not lifecycle authority (P6 §34.1 and GW-DOC-WORK-ITEM-DOCUMENT-SYSTEM §14.2); do not make otherwise lawful current actions unreachable because a valid marker was added externally. Restore remains subject to §34.3, including active-Run and signed-stage refusal.
- Documentation Git confirmation lists the exact changed governed paths from the already-loaded canonical Git-status projection before operator confirmation.

### 16.5 Renderer and theme certification owner

The canonical renderer-to-primitive matrix in §8 remains the sole renderer classification.

Renderer and theme conformance is established against the canonical renderer-to-primitive matrix in §8 by semantic review and the current functional, presentation and integration verification boundaries. A historical physical source inventory — including a former exhaustive renderer-coverage source-certification suite — is not an architectural invariant and does not own this proof. Verification material bound by an Approval is immutable under that Approval and may not be weakened merely to make a candidate pass.

Affected renderer changes consume `GW-DOC-WORKBENCH-UX-V2 §23` and `GW-DOC-WORKBENCH-THEME-V1`. Assessment follows §14.

No feature-local visual baseline or screenshot-as-authority mechanism is introduced.

### 16.6 Canonical foundation ownership boundary

The §8.12 responsibility vocabulary, §8.13 closed semantic APIs and the renderer matrix are canonical authority. Files under `ui/src/primitives/**`, shared stylesheet declarations and consuming JSX are implementation evidence only; they never become preservation targets by existence.

The foundation has three invariant ownership classes:

- **design-bearing composition responsibilities** — primitives whose APIs/markup choose topology, hierarchy, density, responsive form, recurring alignment, interaction mechanics or whole-region state. Their consumers are explicitly allowlisted and their semantic slots remain closed;
- **narrow semantic adapters** — Action, Disclosure, Field, Icon, Notice and Status remain narrow adapters over the pinned foundation and may not acquire screen, workflow, technical-inspection or responsive ownership;
- **specialized content leaves** — Markdown, code/evidence and other §8.19 leaves render content only inside the owning composition and cannot establish another Workbench grammar.

No responsibility is instantiated speculatively. When no current authorized consumer exists, the corresponding production module may be absent. Reintroducing a module for a responsibility with no authorized consumer, adding a new semantic slot, or creating another recurring responsibility requires upstream DESIGN/P4 authority rather than a compatibility or convenience implementation.

The application foundation has exactly one `WorkbenchAppShell`, one selected-WorkItem `WorkbenchWorkItemShell` and one structural responsive-class owner. Generic workflow frame/summary/index/material-selector responsibilities remain absent. A consuming screen composes directly into its authorized Document / Dialogue / Review / Evidence / State / MasterDetail / Terminal interaction class and may not recreate deleted generic ownership under another name.

Conformance is permanent rather than migration-specific:

1. architecture fitness proves the closed primitive API shape, required-absent generic responsibilities, exact production-consumer allowlists and singular shell/responsive/technical-inspection owners;
2. compile/type failures caused by a removed invalid API are compliance signals and must be corrected in the consumer rather than hidden by aliases, wrappers, prop translators, hidden DOM, dual paths, feature flags or CSS shims;
3. recurring primitive/token/shell/hierarchy/disclosure/theme/responsive defects are corrected at the canonical foundation owner rather than patched locally in one screen;
4. browser/certification assertions encode authority-defined semantics and negative invariants, not historical implementation copy or source-string literals;
5. rendered evidence is acceptance evidence only and never becomes screenshot-as-authority or a preservation baseline;
6. typography/density fitness compares foundation role tokens, computed font size/line-height/weight and vertical region bounds across distinct services in Light/Dark/System; a conforming role cannot be visually redefined by a feature selector, and a clipped/hidden human decision is never proof of compactness.

The application-global shell owns the globally visible active saved OpenCode-account status/quick-access affordance required by `GW-FR-073-OPENCODE-ACCOUNT-VISIBILITY`. That affordance routes management to the one Settings owner; it is not itself account-management UI. Repository/account/Skill-library management stays in Installation Settings; productive model/workflow/reference configuration belongs to the selected Project destination.

`RunEventTimeline.tsx` is the one shared chronology presentation adapter over `WorkbenchTimeline`; consuming workflow surfaces do not create or claim a second chronology implementation owner.

Operation request/result events and criterion proof citations (`GW-DOC-CANONICAL-CONTRACTS-V4` §40) are presented read-only through the existing Run-event and review surfaces. Presentation shows operation id, classification, requesting role, exit code or typed not-executed outcome, bounded evidence and result identity. It never reclassifies a result, authorizes a retry or becomes a workflow authority; no new screen, aggregate, transport object, local status algebra or projection is introduced.
