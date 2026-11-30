<!-- Order template: change-design-v2; authority: GW-DOC-LIFECYCLE-CONTEXT-V2, GW-DOC-TECHNICAL-ARCHITECTURE-V2 -->

# Minimum-delta solution design — preparatory direction

**Status:** deliberately narrowed design direction, not admitted DESIGN or executable specification. Finalize only after accepted post-UAT R1 and functional design. Research E01–E35 is the reuse-first factual basis. No new workflow/task model presumed; F05's bounded configuration content is explicitly scoped.

## Requirement-to-solution map

| Design obligation | Requirement | Minimum extension |
|---|---|---|
| D01 | F01,F02 | Existing task dependency/approval semantics and bounded concurrent dispatch |
| D02 | F03 | Existing authority projection narrowed to task/role |
| D03 | F01 | Existing lifecycle, validation, recovery and candidate-set integrity under overlap |
| D04 | F04 | Existing Workbench, exact commands and projections |
| D05 | F05 | Independent skill and workflow assignment resources, existing prompt composition, exact evidence and two Settings destinations |

## Canonical owner/affected boundaries

Amend only actual contradictory propositions in GW-DOC-SYSTEM-BRIEF, GW-DOC-WORK-LIFECYCLE, GW-DOC-EXECUTION-CONTROL-PLANE, GW-DOC-TECHNICAL-ARCHITECTURE, GW-DOC-SPECIFICATION-STANDARD, GW-DOC-LIFECYCLE-CONTEXT, GW-DOC-WORKBENCH-UX and GW-DOC-WORKBENCH-COMPONENT-ARCHITECTURE. Inspect GW-DOC-CANONICAL-CONTRACTS for singular admission/continuation law and change only affected semantic clauses; retain data/schema shapes unless necessity proven. Resolve version pins by existing canonical law; no blanket version bump or migration.

## Existing capability/reuse, behavior to replace, and necessary new concepts

Reuse ExecutionTask, SignedTaskBlock, dependsOn, executionTaskIsEligible, aggregateTaskCompletion, independent Run/Event identity, existing activeProviders map and exact task continuation, SQLite plural task query, Git fresh checkout/replay, pinned provider session, V0–V7, candidate member set/Acceptance and existing Workbench master/detail. Replace singular running-task lookup, global count==0 checks, tickActive held for task lifetime, unnecessarily full prompt projection and single-task observation/command assumptions. F05 introduces only the bounded instruction configuration and exact method/turn evidence semantics in D05; no new task/lifecycle model.

## Technical requirements/architecture

### D01 — Existing coordinator, plural task progression

Retain existing queue ordering and dependency eligibility; select eligible tasks until bounded capacity occupied. A simple deterministic scan across eligible WorkItems before filling remaining slots prevents first-plan monopolization where both dimensions can progress; no new scheduling policy. Admission rechecks exact task state, current approval, dependencies, relevant readiness and capacity in existing serialized transaction; one Run/continuation per task. Replace global singleton lookup with exact-task lookup/iteration over existing running links. Existing driveExecutionTask loop becomes scoped to its task, with transient supervision preventing duplicate drive, not new durable job state. Scheduling exclusion protects only admission/refill decisions; never held across full agent duration. Wake on available capacity and eligible work through the existing readiness-aware scheduling entry; preserve exact ready-root, Settings/account and current runtime checks across asynchronous admission. Manual Start must prove the submitted task's repository is ready (not merely that some repository is ready). Narrow tickActive only for scheduling, retaining necessary shared Settings/account exclusion across task lifetime including between-role gaps. Inspect runtime stop/restart and readiness resume: prevent further dispatch, stop/drain owned execution drives and effects before runtime replacement/close; never run interrupted-Run recovery against live work. Existing tick HTTP/CLI remains the same scheduling command; adjust singular result/return semantics only to the extent required for truthful existing contract. Exact manual task command and queued Acceptance correction share existing admission rules; keep current QA correction semantics. Reuse the existing per-Run OpenCode process, session, private HOME/config, ephemeral port and password, permission binding and cleanup. Actual shared XDG/OPENCODE_DB concurrency, account readiness, credential stability, native tool/skill/MCP correlation and per-Run interruption require pinned-runtime proof. Do not split the credential database, change provider pin or introduce a second provider integration without demonstrated necessity. Fence delayed startup against terminal/superseded Run and dispose only its provider. Verify shared gate resources, preserve necessary exclusive effect guards but not unrelated global task exclusion. Use current schema and the D01.1 fixed initial limit subject to explicit feasibility confirmation. No priority classes, per-project quotas or distributed machinery.

Existing dependsOn remains eligibility-only. PLAN/R3 establish baseline-independent tasks with compatible effects; cumulative changes stay inside one task. Retain immutable Approval baseline and separate candidates; no material dependency types, ancestor patch replay or automatic cross-approval merging. Verify scope/semantic independence and existing candidate-set correctness. Separate successful candidate members are not proof of a combined tree. R3 rejects tasks whose correctness requires another candidate's material or joint proof unavailable under existing semantics; group coupled work. If an actual required case cannot be safely represented, return to functional/design owner for narrowly justified decision, not a general composition engine.

#### D01.1 — Bounded admission and tick contract (candidate decision)

Use a fixed initial limit of **four admitted post-signoff ExecutionTasks** (including linked QA correction), sufficient for two plans with two independent tasks each. No Settings field, per-project limit, quota or scheduler policy API. This is a candidate design decision, not a measured provider capacity; the post-UAT feasibility gate must confirm four productive effects can safely operate or return to DESIGN. Count distinct current RUNNING task IDs plus stopped/invalidated task drives whose effects have not settled; never count each successive Run as a fresh task slot. Existing pre-signoff stage execution semantics are unchanged. A single transient task-ID-keyed set/map of drive promises, analogous to existing stageTurnTasks, is justified for duplicate-drive prevention, drain and capacity fencing; no new persisted facts. Hold a slot until the task is terminal/blocked and its owned effects settle, not merely until a provider exits.

Use existing approval order with existing signed task order. Each refill pass first admits at most one eligible task per WorkItem (prefer WorkItems with no admitted task, preserving order), then fills spare slots by repeated traversal. Skip unavailable roots, stale/ineligible/conflicting candidates and local admission failures with existing governed diagnostic/return behavior; no failure in one WorkItem aborts unrelated admissions. No artificial serial dependency or new priority algorithm. Use existing dependency eligibility; actual overlapping scope/semantic effect incompatibility must be prevented by approved plan decomposition and existing scope enforcement. Distinct WorkItems against one repository use separate immutable baseline checkouts/candidate sets, never concurrent writes to the operator checkout. No cross-approval merge. Cross-Approval same-repository admission protects actual shared effects (operator checkout, state/account/gates) and exact freshness at existing owners; it does not compare changeSurface globally or create a semantic conflict detector. Each Approval produces only its own independently verified candidate set; overlapping candidate paths alone are not a reason to serialize isolated work. If delivery/current repository authority changes, existing freshness/reconciliation law governs the affected Approval, not a new cross-Approval merge or compatibility promise. Neither independent success nor parallel proof authorizes combined integration or publishing.

Under the short tickActive decision exclusion, recheck current runtime, exact ready repository, account/settings guard, current WorkItem/Approval/task and dependency/slot admission transaction immediately before creating each Run. Register one owned drive before releasing exclusion. Never await a complete provider turn or task in tick. Recover existing RUNNING tasks without owned drives only at actual startup or explicitly reconciled operational loss; no periodic recreation of live drives. A drive catches unexpected failure, records the existing applicable operational/precondition outcome against its still-current identity and uses existing bounded recovery or block; in finally settle its effect ownership and request refill via the same readiness-aware callback. Coalesce wakeups during an active pass; drain pending wake once the lock releases. Wake after sign-off, exact ordinary Resume, QA SUBMIT, task slot release and readiness restoration, plus existing periodic safety tick. No new timer loop. Stop prevents new dispatch/continuation; cancel or drain tracked effects before replacing runtime or closing SQLite.

Retain existing POST /api/tick, TickResult and CLI output shape. STARTED means the pass actually dispatched at least one exact Run, with the first such task/Run pair in deterministic admission order; it is **admission/dispatch acknowledgment, not completion or full batch count**. NO_WORK/null/null means no new Run dispatched in that pass (including saturated capacity); existing task/Run reads provide progress. A recovered continuation is reported only once its actual Run is created/admitted. Preserve TICK_ALREADY_ACTIVE 409 for a competing decision pass, not for an active independent task. Manual task Start continues to return 201 and exact created Run, never waits for task completion or silently starts another task. Capacity exhaustion/stale/duplicate identity uses existing conflict boundary, with no mutation. Existing ordinary Resume may return a task to TODO without consuming a slot; linked QA Resume which restores RUNNING must pass capacity admission before its existing exact transition. A failure during async preflight cannot leave a phantom reservation or RUNNING row without recoverable lineage.

#### D01.2 — PLAN and R3 independence enforcement

Amend P2/P3 canonical serial-only provisions and S8/S11 plus existing lifecycle context/PLAN/R3 authoring instructions and conformance questions. Use the existing `order-tasks` block unchanged. Each proposed task must be explainable in current PLAN prose keyed by its planTaskId: (a) independently executable on Approval.baselineCommit; (b) task-local requirement/design/acceptance refs and concern scope; (c) necessary ordering-only dependsOn and rationale; (d) physical forecast and semantic owner/effect boundaries; (e) independent required validation and safe overlap with other tasks. Group changes requiring another task's code or joint proof in one task with ordered internal steps. Do not require a minimum task count for work that is inherently coupled.

Keep mandatory deterministic parsing/admission/concern/gate/ref/scope checks in existing core/execution and authority.validateTaskDefinitions; keep mandatory PLAN/R3 semantic conformance questions and independent verdict in stage.ts and canonical lifecycle authority. Only professional approach prose is editable through F05. Removing the planning or QC skill or changing an editable step prompt cannot remove these generated questions, structural checks, stage limits or the independent R3 verdict. R3 independently reviews the exact PLAN bytes and current canonical task block, checks each pair proposed for concurrent execution for shared mutation/contract/effect or verification coupling, checks each dependency has an actual prerequisite and no material byte-transfer assumption, and checks repeated context/verification versus cohesive ownership. Reject unsafe or artificially fragmented plans, unused ordering edges, insufficient scope/authority, and any task that needs unimplemented capability. Retain existing parser/cycle/concern/gate/authority checks and existing semantic conformance/admission path in stage.ts and authority.ts. Do not infer semantic independence solely from nonoverlapping glob strings, add a graph schema, or force an AI to emit a new machine-readable ledger. A semantic failure returns PLAN; unresolved architectural ownership returns DESIGN. R3 does not repair either. Prove positive independent decomposition, legitimate coupled single task, and negative unnecessary dependency, shared semantic owner and candidate-byte reliance via existing PLAN/R3 conformance paths.

### D02 — Existing context resolver and renderer

At approvalContext/approvalContextForRun retain exact signed closure integrity and all protected paths, but select task-applicable material via existing authorityRefs/acceptanceRefs/concerns, mandatory P1 and applicable P3/P4/P6, signed source identity/ranges and exact role/candidate/failure evidence. Reuse existing source-aware projection, signedAuthorityMember/ref resolution, range custody and renderArtifacts. Preserve relevant task-specific PLAN prose and mandatory transitive authority; retain whole necessary artifact where existing exact narrower selection is unavailable. Never confuse prompt material with the complete protected path/permission set. Do not pass irrelevant sibling authority solely because signed. Hash actual selected context using existing context identity law; reconcile admission versus reconstruction including ordinary mutable TODO/RUNNING task state and existing immutable QA identity, without silently rebinding retained history. No new store, carrier, generic range protocol or unrelated stage prompt changes.

#### D02.1 — Exact selection, origin and identity (candidate decision)

At execution context admission use the existing verifyApprovalClosureBytes and immutable baseline manifest (same signed manifest resolution as signedCriterionResolver). Full closure verification, currentMaterialFresh, packageHash, V0/V1, existing full protected path set and permissions stay unchanged. Resolve prompt selection from signed bytes and retained members only, not from newly reachable current files or regenerated current catalog ranges. Use existing source-aware origin/ref closure functions; fail closed if any required selection is absent/ambiguous or hash-invalid.

Selection is the union of: (1) signed PLAN and the necessary whole R1/R2/DESIGN and project-manifest/lifecycle/verification material needed for the approved task, retaining the entire shared lifecycle artifact where current declarations do not safely distinguish task-specific sections; (2) all applicable signed P1 material, including every exact AGENTS.md instruction and admitted override/extension/default selection; (3) mandatory Order runtime/template refs and common explicit lifecycle declarations actually governing the task, including signed-execution and applicable validation/Acceptance clauses; (4) this task's authorityRefs, acceptanceRefs and applicable concern-owned sources, with existing refDependencies closure and explicit project-only declarations. Preserve signed manifest resolution and declared precedence. Do not add references merely from other tasks' structured block entries (stageArtifactAuthorityRefs currently flattens all tasks' refs for PLAN); retain common PLAN first-line declarations, not a guessed per-heading split. If shared lifecycle prose declares material without narrower attribution, retain it; PLAN/R3 must make genuinely task-only authority expressible through existing task refs. Use whole signed ArtifactRef members or already-retained exact Order ranges; no new generic slicing or summary substitution. Resolve task-specific concern sources against signed manifest/baseline and exact signed closure membership, not current filesystem expansion. Keep independently mandatory Order-origin selection even if an explicit project ref has the same spelling; resolve explicit refs using selectSignedAuthorityMember and existing origin law. Deduplicate exact members and render through existing renderArtifacts ordering. The only eligible omission is signed material demonstrated unrelated to this task/role after mandatory/common and transitive closure. No role may omit its governing criteria for token savings.

For ordinary Builder/Reviewer/Remediator use the same task-scoped authoritative artifact set plus existing role-specific instruction, exact candidate/reviewer input or failure trigger as applicable. QA retains exact immutable submission/event/trigger lineage and required member proof. Use existing canonical contextHash formula over stage, role, WorkItem/source, **immutable task fields** (exclude mutable state for new semantics in ordinary as well as QA), selected material projection and corresponding projectAuthorityForSources projection; keep existing QA fields. Hash and render the same selected set at admission and reconstruction, compare Run.contextHash before invocation, reject missing/changed identities rather than silently re-resolve. Do not retroactively alter stored Run/context hashes. Retained legacy context semantics must remain resolvable under their existing authority pins; if current schema/approval pin cannot discriminate the changed interpretation, resolve a minimal versioned canonical semantic admission before implementation. Do not add a context database, carrier or blanket schema migration. Provider assertAgentInstructionsResolved receives complete required signed P1 closure; full protectedPaths stay sourced from complete approvalClosure, including omitted prompt material.

##### D02.1a — Closed signed selector and retained semantic identity (G04)

Use the verified `approvalClosure` and unique PROJECT_MANIFEST member via the same immutable baseline read/parse as `signedCriterionResolver` (authority.ts:247–275). A pure selector consumes only the verified signed set and exact immutable manifest/WorkItem schema/task. Do not call `resolveCurrentStageAuthority`, current catalog selection or current-tree expansion to choose payload members. Keep freshness checking separate. The exact inclusion algorithm for new semantics is:

1. Retain signed PLAN plus all signed R1/R2/DESIGN lifecycle outputs, source and PROJECT_MANIFEST members and any non-governance members from the current execution material set (except R3 remains the approval root, not injected merely for membership). Whole lifecycle artifacts are retained, not heading guesses. Retain every signed P1 governance member, including AGENTS.md and inherited/override/extension authorities; this is the conservative common set.
2. Read each retained R1/R2/DESIGN/PLAN and signed R3 bytes using existing artifact custody. Reuse the declaration logic of `stageArtifactAuthorityRefs` (authority.ts:593–619), refactored to take verified bytes rather than current-tree read; `stageTemplateAuthorityRefs`, `stageDocumentAuthorityRefs` and `authorityDispositionOwnerRefs` retain schema-specific law. For PLAN only omit the appended flatMap of every task's acceptanceRefs/authorityRefs; keep actual document declarations. For v1, where body-reference detection cannot safely distinguish sibling material, retain all detected explicit refs. Include declared manifest stageAuthorityRefs for all admitted stages R1–R3 (v2), and explicit project-only dispositions, overrides/extensions. Resolve mandatory Order refs from the retained versioned runtime/template/default selections of the signed package, including signed execution and candidate/validation refs; do not substitute the current `mandatoryOrderRuntimeRefs` catalog versions for retained selections. Preserve both origins for same-spelled mandatory and explicit refs.
3. Add exactly selected task authorityRefs/acceptanceRefs and applicable concern authority sources. Match manifest concern authority patterns against verified signed project governance paths using existing repositoryPatternMatches and signed manifest layer law; require every applicable pattern expansion from immutable baseline to be represented in the verified package (reuse repository committed-file/tree and project resolution owners, never current files). Add any explicit gate materialRefs for the task's signed gateIds through existing signed ref resolution. For a concern or gate dependency that cannot be distinguished safely, retain its whole signed member; missing required membership fails closed. No path/name guessing.
4. Resolve common + task seeds via existing `resolveSourceAwareAuthorityRefs` and `resolveAuthorityRefClosure` with signed manifest.refDependencies, exact admitted Order ref IDs from signed members, inherited defaults/overrides as already admitted. Map explicit refs through `signedAuthorityMember` / `selectSignedAuthorityMember`; mandatory Order-origin selection by exact retained orderSource.ref; validate project-only origin and unique membership. Reuse `projectAuthorityForSources` with project authority reconstructed from signed manifest and admitted signed paths, not current resolved reachable authority. Retain applicable refDependencies transitively. If a retained signed governance member cannot be proven unrelated because legacy/common selection is ambiguous, keep it. Exclude only governance members attributable exclusively to other tasks/concerns/gates after these sets; deterministic deduplicate in existing ordering, use renderArtifacts with retained exact ranges. Keep the complete signed closure for protection/V0/V1.
5. Introduce the next versioned lifecycle-context semantic pin through the existing Order authority catalog/retained owner version mechanism; new approved packages carry the new mandatory runtime ref, older packages with prior retained lifecycle-context owner versions use their original context-selection/hash interpretation. Identify the exact new version by signed Order origin/member ownerVersion, not mutable installed version or path. Reject ambiguous version mixture as existing package precondition. For new selection hash immutable task fields for ordinary and QA with the exact same selected material/projection at admission and reconstruction; existing legacy ordinary hash may use original task state, so preserve original reconstruction path and never rewrite stored hashes. Current freshness/return law remains authoritative: if a legacy package becomes stale it returns normally, not silently re-signed. A03 implements the minimal explicit version selection; no new context field/store. Final accepted-source version numbering must be reconciled with actual catalog rather than overwrite a retained pin.

#### D02.2 — Matched efficiency proof

Use a representative approved independent task set with deliberately distinct relevant authority and measurable work in at least two WorkItems (two tasks each). Run the same accepted baseline, requirements, signed task/gate scopes, pinned model/settings and environment in serial (one admitted task) and bounded parallel (four); use existing test fixture control of admission only, not a production setting. Compare from sign-off/admission readiness through final task verification/Acceptance readiness; include all role and retry work, required gates and waiting. Record observed overlapping productive turns (not overlapping task labels), elapsed wall time, total injected prompt bytes and actual provider input/output usage where exposed, with exact run/evidence identities. Compare old broad closure vs selected context for same task/role input, preserving all governing material and proof. Repeat matched runs at least three times if practical, report individual results and median; no invented billing/token data. Deterministic simulation proves effect/identity and context-size mechanics, not live billing or model quality. Accept only actual overlap on both dimensions, lower median wall time for matched representative parallel work and strictly less irrelevant injected input material in the task-distinct case, with equivalent correct scoped outcomes and all mandatory proof; separately report measured token difference or explicitly unavailable usage. A lack of observable token usage is not proof of token savings; establish an admissible measurement method before final certification. No new telemetry product. G05: isolate comparisons with existing harness and exact same input/evidence: (a) broad versus selected authority with the same method text/serial admission; (b) all relevant-plus-unrelated candidate methods versus selected applicable methods with the same authority/serial admission (test-only negative comparator, never productive default); (c) serial versus four-slot with identical selected authority/methods and same tasks/gates; (d) previous admitted application versus corrected application on matched outcomes. Record per comparison exact input bytes and measured provider usage if exposed, time, task/role counts and correctness; actual model quality and usage require real provider runs, fixtures prove mechanism only. Use three matched repetitions for actual timing unless a documented environment restriction prevents it (then do not claim median improvement until sufficient runs). No broad product-level performance claims from synthetic benchmarks.

### D03 — Existing per-task proof and aggregate lifecycle

Retain each Run role, existing workspace/replay, candidate capture, V0–V7, task terminal states, bounded recovery and candidate member evidence. Audit every former global assumption in admission, continuation, finalize, task-local block/cancel, startup recovery and aggregate transitions. Exact current approval/Run/task rechecks must reject late results after cancel/upstream return; protect other approvals. Derive ACTIVE while independent ready/running work can progress; BLOCKED when no such progress remains due to blockers, not merely capacity wait. Use existing state vocabulary. Existing execution Resume takes only WorkItem ID and requires exactly one blocker/no active Run; extend its owning command to identify the exact blocked task, even while siblings run. Preserve stage Resume and existing QA lineage/budgets. Recheck current task/Run/approval at every asynchronous finalization/continuation and approval-wide return; mark/fence affected Runs, not only task rows. Gate execution already supports cancellationSignal at shell boundary; reuse it where necessary to stop exact effects, or drain without admitting late proof/releasing capacity prematurely. Keep evidence per Run and preserve all independent work. Keep all-task completion predicate and atomic exact candidate membership/Acceptance admission; verify duplicate simultaneous completions and no partial set acceptance. Existing per-member QA correction and retest remain; no new aggregate candidate or validation subsystem. Reuse existing proof, extend tests for actual concurrent races, not duplicate ordinary serial cases.

#### D03.1 — Exact lifecycle transition integration

Reuse `transitionWorkItem` and existing task/Run state owners. No new WorkStage, WorkItem status, task status, event vocabulary or persisted aggregate. Derive aggregate execution policy once in existing pure core ownership from current Approval task facts; enforce it atomically at existing state mutation boundaries. Finalize actual exact signatures and versioned clauses after successor inspection. The following is the necessary transition closure, not a separate executable state machine.

| Current boundary / event | Required state/effect and scope | Existing producer / proof owner |
|---|---|---|
| IDEA → R1 → R2 → DESIGN → PLAN → R3 → AWAITING_SIGNOFF (including admitted early R1 terminal) | Unchanged single stage owner, proposal/adoption, human input, conformance, source/authority return and exact sign-off rules. Different WorkItems may progress independently; no new intra-WorkItem pre-signoff parallelism. | lifecycle.ts, stage.ts, authority.ts; existing stage and conformance tests. |
| SIGN_OFF | Same transaction creates one Approval, all signed TODO tasks, EXECUTION/ACTIVE. Wake existing readiness-aware scheduler only after commit; no unsigned or partial execution. | authority.ts/signOffWorkItemUnlocked; daemon sign-off tests. |
| Ordinary exact task start | Current EXECUTION/ACTIVE, TODO, satisfied dependsOn, exact target readiness, capacity and compatible independent work. Atomic RUNNING + Builder Run, one drive per task. Unrelated active work is not exclusion. Revalidate within admission; blocked task never starts implicitly. | execution.ts/startExactExecutionTask/startEligibleTask, coordinator.ts, SQLite; admission/duplicate tests. |
| Role transition / checkpoint / bounded retry | Task stays RUNNING across completed predecessor Run → exact REVIEWER/REMEDIATOR or permitted replacement Run, even when no provider is active. Preserve one active Run per task and existing trigger/budget; no new task or reset. Task-local checkpoint evidence; stop/fence effects on invalidation. | execution.ts/continuationForRunningTask, core/execution.ts/decideOperationalRecovery, validation.ts. |
| Local failure / cancellation / exhausted retry | Only exact task and Run become blocked/terminal as existing classification requires; independent eligible or RUNNING siblings continue. WorkItem stays ACTIVE if independent work can progress; becomes BLOCKED only when no such work remains because of blocked tasks. Capacity waiting alone is not BLOCKED. Recompute on every terminal task transition; repeated block is coherent, not second generic BLOCK_CURRENT_OWNER. A dependent waiting on blocked prerequisite is not falsely eligible. | execution.ts/setWorkItemExecutionBlocked, failure and finalization callers; coordinator.ts/cancelRun; pure aggregate/lifecycle policy. |
| Exact execution Resume | Require current Approval, exact BLOCKED task and existing resolved-blocker/freshness rules; no active Run for that task. Permit independent siblings (including other blocked tasks). Ordinary resume returns only selected task to TODO; existing linked QA resumes exact RUNNING continuation; recompute aggregate status, preserve pre-signoff Resume. No task switch may reset existing budgets or revive stale approval. | coordinator.ts/resumeWorkItemUnlocked, core/execution.ts/executionResumeIsAllowed, server.ts/http.ts and Workbench. |
| Task success / all-no-op / mixed change | Atomically finalize exact Run and task; recompute all current tasks. If some tasks outstanding, remain EXECUTION with derived status. All successful and all no-op → COMPLETE/ALREADY_SATISFIED; any candidate-producing member → AWAITING_ACCEPTANCE/ACTIVE with exactly one existing OPENED or REVIEW_COMPLETED. No early completion, no duplicate round, no fabricated combined tree. | execution.ts/completeExecutionAggregate, publishCandidate and final proof; core/execution.ts/aggregateTaskCompletion; candidate review folds. |
| Actual stale approval / source change / SPEC_INVALID / upstream design failure | Existing classification determines exact earliest owner; invalidate affected approval, stop new admissions/continuations, fence all its active/late effects, preserve historical evidence and other approvals. Do not let a second stale Run overwrite already-returned stage or current Approval. Re-entry and new sign-off use normal stage law; old task effects cannot mutate new authority. Preserve separate explicit Acceptance source/authority recovery. | execution.ts/blockOldApprovalAndReturn/reviewFailureReaction; work-item-source.ts/reconcileWorkItemSources; authority.ts/reconcileWorkItemAuthority; existing source/authority owner policy. |
| Startup / shutdown / runtime replacement | Reconcile exact interrupted candidate or recorded operational loss per task; do not recover live work on scheduler resume. Prevent old drive effects after shutdown, preserve task claim through between-role gaps, release capacity only when effects stopped/drained. Multiple interrupted tasks use independent recovery budgets. | coordinator.ts/recoverInterruptedRuns/stopCoordinatorScheduler; execution.ts/reconcileInterruptedCandidate; Settings/account guards. |
| AWAITING_ACCEPTANCE / queued QA | Existing exact current member/submission/sequence/hash checks, one review at a time per Approval; queued correction atomically reopens exact candidate task as REVIEWER and enters EXECUTION/ACTIVE. Shares bounded scheduler with unrelated WorkItems. Retain existing finding/disposition/retest and no-op challenge/return. | coordinator.ts/Acceptance commands, execution.ts/startEligibleTask; existing candidate review owner. |
| Acceptance / COMPLETE / history | Existing explicit human ACCEPT with exact proof and no unresolved findings; no-op terminal semantics unchanged. COMPLETE and historical Approval/Run are observational, not execution authority. No new stage or publishing effect. | authority.ts/Approval observation, coordinator.ts/Acceptance, core/lifecycle.ts. |

Every producer that writes a WorkItem lifecycle tuple, task state, Run control outcome or controlling proof must be mapped to the existing owning transition and exact current identity, including delayed provider startup, gate result, validation event, candidate capture/recovery, cancel, source refresh and final review. Recheck same WorkItem/Approval/task/Run and appropriate state atomically before any controlling mutation; do not add a second status owner. Use existing WorkItem mutation guard for short conflicting mutation/adoption boundaries, not the agent lifetime. A source/authority failure or an unexpected execution-drive error in one WorkItem cannot strand or globally serialize unrelated admitted work. If genuinely missing fact/transition is demonstrated, resolve smallest change at canonical owner; no new workflow framework.

### D04 — Existing Workbench and command boundary

Adapt existing task master/detail, current-owner/validation projections and exact task/Run mutation targets. Use existing task list and executionTaskRuns; show all active tasks and accessible blockers, exact selected detail and historical read-only state. Queue conveys concurrent WorkItem activity using minimum necessary existing row/status projection. Keep navigation/header, PLAN Markdown, Approval and Acceptance composition; derive existing rail/attention/recovery from current aggregate without hiding selected task's exact action or mistaking legitimate mixed states for convergence. Preserve stage/Approval/Acceptance/historical selection and use existing core lifecycle browser boundary, not a parallel browser transition implementation; no new global activity panel, dashboard, graph, settings screen or metrics view. Correct Context/Evidence/rail/currentness only where singular consumers break. Reuse exact start and Run cancel routes; extend existing execution Resume boundary to take exact task identity (E15/E19 prove the current single-blocker command insufficient); preserve non-execution Resume. Correct deriveObservationCoherence/current attention/validation projection and workbench-presentation selection so valid ACTIVE+BLOCKED siblings are not indefinitely CONVERGING and stale/historical selections cannot retarget mutations. Queue must distinguish active execution from merely ACTIVE lifecycle status using minimal existing canonical observation, no per-row broad Run fetch by default. Preserve existing Project navigation and Settings account guards. Reuse existing HTTP and canonical ingress, no new DTOs. Test changed interaction states in pinned component grammar, responsive/theme/keyboard and stale selection.

#### D04.1 — Exact existing interactions (candidate decision)

Retain the existing task list and selectedTask/selectedRun detail, existing validation/evidence components and WorkItem rail. Default selection only when no valid explicit selection: first actionable blocker, then active task, then first eligible, then first task, in signed order; when user selects valid task/Run do not retarget because another task starts/blocks/completes. Historical Approval or explicitly selected older Run is observational; selecting current task/latest Run restores applicable actions. Show each task's state in the existing list: running (including between-role continuation), ready TODO, dependency-waiting TODO, blocked, verified candidate/no-op. Derive from existing task/dependency facts and Run events at browser-safe lifecycle owner. Task-specific validation uses existing deriveValidationBoundary evidence logic for the selected task, not global attention owner's proof. WorkItem aggregate rail/attention is separate: blocker reachable, mixed active/blocked coherent, no fake current selection or permanent CONVERGING.

| Current selected task / observation | Existing detail/action behavior |
|---|---|
| Eligible TODO, current Approval | Start exact task; no optimistic RUNNING. Server atomically rechecks capacity/eligibility. Existing typed conflict and refresh on saturated capacity, stale or duplicate start. |
| TODO with unsatisfied dependencies | Show waiting, no Start. Do not label failure or imply candidate bytes transfer. |
| RUNNING with active Run | Show latest role/validation/events; Cancel targets exact active Run ID captured at action invocation; no unrelated cancellation. |
| RUNNING between roles | Show continuation/progress from task state and previous Run; no Start or Cancel of terminal predecessor. |
| BLOCKED current task | Show its own terminal controlling failure and existing Resume resolved blocker; enabled under exact existing blocker/freshness law, even if siblings active/blocked. |
| CANDIDATE_DONE / ALREADY_SATISFIED | Existing outcome/evidence, no task execution controls; existing Acceptance decision unchanged. |
| Historical or stale/unavailable observation | Historical read-only; stale/pending/error cannot authorize action; preserve selection and existing exact return/currentness/error affordance. |

Keep Start and Run Cancel endpoints. Extend existing POST /api/work-items/:workItemId/resume with a closed execution-only body `{executionTaskId: ExecutionTaskId}`, parsed using existing canonical branded schema; no extra DTO or alternative endpoint. Non-execution retains exact empty body; execution rejects empty/foreign/old/unresolved task identity (no implicit first blocker). Response retains WorkItemSchema. Server and coordinator enforce current WorkItem/Approval and exact task, actual blocker resolution, no active Run for that task, existing QA lineage and required readiness. Ordinary Resume only marks selected task TODO; linked QA preserves exact existing continuation and admits capacity. Browser http.ts passes exact selected task ID; other Resume consumers remain empty-body stage command. Capture IDs at click; pending/error state applies to that action, not another selected task. Retain existing useQuery keys tasks(workItemId), runs(workItemId), runEvents(runId), currentApproval(workItemId), and exact historical approval keys. Use existing invalidation owner and polling for execution observations (including task RUNNING with no active Run, queue waiting and blocked/active transitions); ignore superseded query/action results for a different task/Run. No new browser workflow state or global mutations disabled solely by another task's active Run.

Queue retains existing project list and navigation. For visible current EXECUTION rows, reuse the existing tasks GET and current Approval identity to derive compact counts/status (active tasks and blocked tasks; pending/unavailable honest). No per-row Run/event/authority fetch, no new queue DTO or endpoint; reuse query cache and existing polling cadence while relevant, stop polling outside applicable rows. WorkItem lifecycle label alone is not proof of running agents. Preserve cross-project navigation and existing aggregate label; no new global panel. If post-UAT tasks GET is not current-only, filter by exact current Approval through existing observation, never infer current from task ordering. For G06 use one existing tasks/current-Approval observation per rendered EXECUTION WorkItem, shared query cache keyed by exact WorkItem and existing observation cadence; no new polling timer or per-row Run/event requests. Enable only while queue visible and row is rendered/current EXECUTION; disable on unmount/project switch/non-EXECUTION; deduplicate detail and queue reads by existing keys, do not fan out on every render. Verify request counts with existing browser/network test: N rendered execution rows need at most N task reads and N current-Approval reads per existing refresh interval, excluding explicit user invalidation, no requests for hidden/non-execution rows or new repeated requests for same key in one refresh; zero per-row Run/event fetch. Revalidate load behavior at accepted baseline; use minimum existing component and styling changes, not a new design system. Capture actual existing queue and execution detail at desktop/narrow, Light/Dark/System, keyboard/focus, mixed active/blocked, selected/historical and stale/pending states using existing browser/atlas owner. Exact rendered acceptance and pinned component verification remain a DESIGN gate, not claimed here.

#### D04.2 — Pre-implementation feasibility gate (G05)

R1/DESIGN must run a focused actual pinned OpenCode v2.2.6 (or exact accepted successor pin) probe before final task sign-off. Use existing productive admission and Drive fixtures: four simultaneous isolated workspaces/processes sharing existing persistent OpenCode state, unique actual ports/session/registry/controller correlation, distinct native read/edit/tool inputs and evidence, exact signed instruction/permission/credential binding. Keep all four productive turns genuinely overlapping with a controlled barrier, cancel one during active work and one during delayed admission, prove only its process/session/config is cleaned, others complete with no cross-session results, workspace leakage, store locking/corruption or credential mutation. Prove concurrent required gate invocation with existing isolated workspace/environment and test state/scratch roots, or narrowly serialize the exact unsafe shared effect. Use scratch/controlled test account; no live credential changes. Fix only existing harness correlation where needed for the probe under separately authorized verification work; do not alter production provider or pin to make probe pass. Record exact binaries, commands, state identities, overlap, terminal results and negative proof against accepted UAT commit. If failure, return to DESIGN with actual mechanism and smallest necessary correction; no automatic database split/provider replacement or wider scope. No actual probe has been executed in this documentation change.

### D05 — Governed workflow prompts and discipline skills (minimum candidate design)

F05 adds exactly two independent configuration responsibilities to existing Order, and read-only invocation evidence. It does not add an agent runtime or change work semantics. Research E30–E35, external skill screening and the F05 closure audit support this candidate design. Preserve mandatory P1–P7 authority, stage/role boundaries, output schemas, provider permissions, event admission, gate/QA/Acceptance and D02 full signed-closure law. Editable text is methodology, not a substitute for any of those constraints.

#### D05.1 — Ownership and one-way references

- **Skills:** one stable application-owned skill ID, display name and exact nonempty Markdown method per independently managed discipline resource. No workflow/category, assignment, reverse relation or executable scripts/tool declarations in the skill. IDs and shipped inventory are fixed for initial scope; editable text only. Do not build creation/deletion/import, a marketplace, nested skill dependencies, version-management UI or native skill installer.
- **Step prompts:** one stable prompt ID, display name and exact nonempty Markdown instruction body describing how to interpret the workflow inputs and perform the decision responsibility. Shared stage/role defaults can reference the same prompt ID. Editing a shared resource explicitly shows its affected category/steps; do not clone identical prose, add implicit override chains or introduce a separate custom-prompt creation feature.
- **Workflow assignments:** one unique record keyed by existing WorkItem kind and admitted stage or existing post-signoff role, with the existing QA-linked context distinguishing ordinary from linked review/remediation. Schema version determines which steps are actually admitted, not a new sequence definition. Each category/step independently owns its prompt reference and required/conditional skill references. Required references are unconditional; conditional reference is exactly (skillId, projectId, concernId). One row per exact selector; OR across matching rows. Existing canonical branded ProjectId/ConcernId types and exact manifest membership; no regex, expression language, natural-language classifier, inferred cross-project mapping, new task field or reverse skill assignment. All skill/prompt refs must resolve, reject duplicate keys/refs and malformed conditions. Project/concern selector lifecycle is specified in D05.2a. Preserve existing WorkItemKind/WorkStage/RunRole/QA lineage as the only runtime classification. No new role for QA or document work.
- Skills and step prompts are separate resource definitions in one small application instruction configuration; workflow assignment references identities only. Physical storage in one atomic document does not transfer semantic ownership. Pure resolution consumes immutable typed data and exact existing context facts; effectful reads/writes/rendering stay at existing shell/daemon boundaries. No DTO layer or shadow lifecycle/authority model.

#### D05.2 — Initial default coverage and selection

The following fixed initial inventory is a candidate minimum method set for validation, not a requirement to install external plugins. Default prose must be independently authored or exact license-cleared adaptation as governed by research; no generic persona-only text or arbitrary mandatory architecture pattern. Each skill has a concise transferable method, evidence/quality discipline and scope/authority restraint:

| Skill ID (candidate) | Required method content |
|---|---|
| research | Evidence-first fact gathering; hypotheses/falsification; distinguish observation, inference and unknown; trace cause not symptom; report gaps. |
| requirements | User outcome, functional boundary, acceptance/negative cases and unresolved intent; trace to owning authority; no technical solution. |
| architecture | Inspect existing capability and ownership first; compare minimum reuse alternatives; specify contracts, effects, failure and integration; no speculative abstraction. |
| planning | Exact objective, cohesive task decomposition, baseline independence, justified eligibility edges, scope/ref/gate trace and checkpoints; keep coupled changes together. |
| engineering | Inspect existing implementation, make minimum scoped change, preserve contracts/typing/ownership, use signed checkpoints and evidence; applies to code or document-only task mechanics without presuming stack. |
| backend | Data/invariant, concurrency, transactional/effect and API boundary analysis; do not assume architecture or technology. |
| ux-design | User task, information hierarchy, existing interaction/design system, all states, accessibility and responsive behavior; evidence before redesign. |
| ui-engineering | Existing components/state/action identities, accessibility/keyboard/responsive behavior, actual rendering and error handling; no new system. |
| devops | Reproducible config/build/deployment/rollback and environment/effect isolation; no unauthorized delivery or credentials. |
| documentation | Canonical ownership, exact references, reconcile contradictions and remove shadow definitions, preserve historical provenance. |
| qa | Requirements/user outcome coverage, exact submitted finding and retest, observable evidence, distinguish upstream from repairable; never accept on behalf of human. |
| qc | Independent review against exact criteria, scope/minimum change, regressions and verified evidence; no self-edit or self-certification. |

Stage/role prompts contain only responsibility and how to consume the existing supplied inputs, not duplicated skill methodology or new governing rules. Ship one prompt body per row below (R1 has distinct existing kind variants; shared later stage/role defaults across CHANGE/DEFECT). Each supported category has independent assignments even where prompt resource is shared. No prompt for unavailable stage, human sign-off/Acceptance, deterministic gate, cancel, or source operation that makes no LLM call.

| Existing category / admitted step | Default step instruction intent | Required method skill references |
|---|---|---|
| CHANGE R1 | Establish relevant facts, current capability and gaps from source evidence; no product/design decision. | research |
| DEFECT R1 | Trace reproduced failure to causal owner; identify upstream mechanism and evidence; no fix. | research |
| INVESTIGATION R1 | Answer the exact investigation from evidence; use existing allowed terminal outcomes. | research |
| AUDIT R1 | Evaluate exact subject against resolved criteria and report supported findings; no correction. | research, qc |
| CHANGE/DEFECT R2 | Resolve functional intent and observable delta, acceptance and authority dispositions from R1 and current sources. | requirements |
| CHANGE/DEFECT DESIGN | Resolve minimum architecture and integration from accepted requirements and existing owners; no changed intent. | architecture |
| CHANGE/DEFECT PLAN | Define exact tasks and verification from admitted design; use existing signed task block and D01.2. | planning |
| CHANGE/DEFECT R3 | Independently review current package and dependencies; emit existing readiness verdict/return, never repair. | planning, qc |
| CHANGE/DEFECT BUILDER | Realize exact signed task on admitted baseline; preserve no-op/checkpoint behavior. | engineering |
| CHANGE/DEFECT REVIEWER | Independently evaluate exact replayed candidate, actual forecast deviation and V4 obligations. | qc |
| CHANGE/DEFECT REMEDIATOR | Correct only exact proven trigger within signed scope; no redesign. | engineering |
| CHANGE/DEFECT linked QA REVIEWER | Assess exact submitted findings and ordinary independent review; preserve causal evidence and human disposition. | qa, qc |
| CHANGE/DEFECT linked QA REMEDIATOR | Correct exact proven finding/trigger in replayed candidate and retain QA evidence; no self-assessment. | engineering, qa |

Specialist skills backend, ux-design, ui-engineering, devops and documentation are selected only by workflow-owned explicit conditional assignments, or by deliberate unconditional assignment of that step. No default guesses about external project concern IDs. For Order's own manifest only, the exact seed rows are specified in D05.7; no `core` mapping is assumed. Do not equate foundation with DevOps or any broad concern with documentation. For other projects and those specialist cases, operator explicitly assigns exact project/concern selectors on the desired step using existing project/manifest facts, or makes a required assignment; general method remains functional without per-project config. PLAN/R3 must flag a materially required specialist methodology not configured, not invent implicit routing. No new project-specific override layer. Before admission, validate exact step, current configuration references, signed task concern membership/current source where applicable. Evaluate unconditional and conditional union once, deduplicate by ID, deterministic order required references then matched conditional references sorted by skill ID (deduplicate first occurrence); no unrelated skill prose, no recursively loaded resources.

##### D05.2a — Conditional selector lifecycle (G08)

Validate resource IDs, assignment keys, exact selector tuple and duplicates structurally on every load/save. At Save, new/changed conditional rows must select a currently configured READY project and exact manifest concern; an existing unchanged row may be retained if the project is disconnected/unavailable or concern removed/renamed. Show that row as inactive/unavailable with exact stored identity; operator may remove it or choose a new exact pair. Do not silently rewrite or globally invalidate the file, invent mapping or prevent unrelated execution. A row is applicable only to the exact current WorkItem project and concern set (signed manifest/task for execution); disconnected/unavailable current target still follows existing target readiness law; retained signed chain never re-resolves against current project configuration. On reconnect with same exact project/concern identity, a new chain may match it; no new task fields. If concern/authority change makes current approval stale, existing freshness law applies. An unresolved referenced skill/prompt or duplicate identity is a structural error and rejects publication; corrupt effective resource blocks new admissions, not existing valid bound chains. Existing project/manifest inspection endpoints are used for selector choices; if they do not expose exact concerns, minimally extend the existing project inspection owner with the canonical manifest concern identities only, not a new catalog or DTO. General default methods remain usable without conditional rows. PLAN/R3 flag explicitly required methodology absent for actual work via existing semantic review, without inventing mandatory project-specific mapping.

#### D05.3 — Configuration, editing, activation and custody

Use one tracked shipped JSON resource containing exact Markdown strings, stable IDs and above assignment records (candidate path `resources/agent-instructions.json`, included by existing app archive/package). Existing state-root/config owner exposes one optional saved current document `agent-instructions.json` under stateRoot, separate from OrderConfig v4 because method editing must not replace runtime or block unrelated active tasks. If absent, validate and use shipped resource; no auto-write or separate install setup. Saved complete validated document is the current source, not a per-project or layered merge; no automatic overwrite/merge on upgrade. Retain valid saved edits, and fail closed with existing Settings error if missing required coverage/invalid incompatible bytes; reconcile exact resource format on future incompatible upgrade only if actual need. Strict canonical typed resource contract, one format version, exact expected-hash state response and one expected-hash Save operation using existing shell config atomic temp-write/rename/fsync and private non-symlink state-root protections; no SQLite table/migration or second persistence system. Existing Settings daemon owns short mutation exclusion for this document and validates complete references before publishing; reuse auth/session and error boundary. Do not use beginSettingsMutation's active-Run/runtime-replacement path or modify model/account settings. Reject stale hashes without writing, preserve dirty buffer and show reload conflict. Concurrent admission reads one complete immutable snapshot, old or new, never partial mixture. Exact GET/Save route naming and canonical contract adoption at existing server/settings/http owners; candidate endpoints GET/PUT /api/settings/agent-instructions, response canonical configuration plus sha256, mutation full configuration plus expectedSha256. Server must enforce fixed resource inventory and valid assignment coverage; no arbitrary file paths, editing historical resources or server-side template evaluation. Existing authentication and browser mutation origin restrictions apply.

A **new STAGE attempt** binds its one resolved step prompt and applicable skill bytes at existing stage admission. Interactive reply, checkpoint and format repair retain that binding. A **new signed task's first admitted Run** binds the resolved method resources/assignments for all applicable existing Builder/Reviewer/Remediator and linked QA variants of that task, selected against immutable signed concern facts; only the current role's selected text is rendered at each turn. Keep those exact bytes/identities for the whole task causal chain, including retries, Resume, between-role gaps, later QA correction and restart. Never select newer defaults for a task with existing chain evidence. A new task with no admitted Run uses the then-current valid configuration. Pre-signoff new explicit attempt can use current methods, not silently revise previous verdict. Method revisions do not themselves change canonical authority/contextHash or signed package; existing material authority changes still trigger existing freshness/return/reapproval. Keep D02 context identity separate; add method binding digest to invocation provenance, not reinterpret retained legacy context hashes. Do not call method text canonical authority. Preserve old Runs as legacy/no retained method binding; no fabricated historical prompt or automatic migration. Legacy boundary (G09): an exact legacy signed Approval is identified by retained pre-D02 new-version pins and absence of a governed method-binding event. A completed legacy candidate remains valid under existing authority/proof. The first new QA REVIEWER for an exact human SUBMIT against that legacy candidate binds current methods (all task role variants) under its new Run, explicitly records legacy predecessor/member event and submission, and leaves previous evidence unmodified; subsequent QA review/remediation uses that binding. An eligible legacy TODO task with no binding (including an ordinary explicit Resume) may bind at the new Builder admission, recording any prior legacy attempt. An unfinished unbound legacy RUNNING task recovered on upgrade must first take existing interruption/precondition block, never automatic rebinding; exact operator Resume uses existing freshness and budget checks, and ordinary TODO start binds as above. For linked QA Resume of that legacy task, admit the exact existing continuation Run with new binding in the Resume/admission transaction before driving it (same role/trigger, no budget reset). New-version governed task missing required binding is corruption, not legacy; old-version chain with any governed binding event must use it and fail on missing/corrupt evidence. No task/history migration or fabricated historical method. Existing eligible explicit QA SUBMIT or Resume is the authorization boundary, not a new command. Preserve historical legacy context interpretation even when a new method binding is attached.

Use existing Run evidence custody and Order-side `PROVIDER_DIAGNOSTICS_RECORDED` evidence reference mechanism (already used for Order admission diagnostic): before first effect, persist immutable typed binding evidence for exact Run/task identity, method version hash, relevant exact source bytes, prompt/skill references and selection reasons. Bind stage first Run or task first Run; subsequent Run uses existing causal predecessor/task lookup and verified evidence hash, not mutable settings; store exact current role binding reference, not full library copies. Write evidence before authorizing productive effect and link in existing Run event transaction where possible; unlinked prepared bytes are not authority and cannot be used on restart. Missing/ambiguous/corrupt binding on a governed continuation blocks using existing precondition failure; no fallback. No additional history/config database, Approval field, task field or generic snapshot service. Confirm exact transactional crash/recovery admission behavior at accepted source and use smallest existing event owner extension only if diagnostics evidence cannot express the exact required fact.

##### D05.3a — Exact retained binding and editor contract (G10/G11)

Use closed canonical P6 schemas at core/contracts for the configuration and exact Order-written evidence; not DTO projections. Configuration v1 exact fields are D05.7 (skill/prompt {id,name,markdown}, assignment {kind,stage,role,qa,promptId,required,conditional}; conditional {skillId,projectId,concernId}); names/IDs/key coverage are fixed, markdown valid nonblank UTF-8/no NUL, strict unknown-field rejection, exact unique required IDs/conditional triples. Canonical GET state is {configuration,sha256} over exact effective file bytes; PUT is {configuration,expectedSha256} → same state or existing 409 stale current state; server computes readback SHA and validates fixed IDs/names/keys, reference integrity and D05.2a. Use one current-resource owner and one save transaction, no runtime replacement. Serialize document using existing canonicalJson or exact deterministic JSON writer (shipped source D05.7 is byte-exact; saved state identity hashes actual stored bytes). Existing MarkdownEditor receives selected text plus **loaded whole configuration SHA** (not just text hash) as sha256 and captured resource key; onSave(expectedSha256, markdown) changes only that selected resource in the exact loaded configuration snapshot, submits full proposed config with captured hash, maps UPDATED/STALE to existing ExpectedHashWriteResult with exact selected text and new/current config hash. Never splice onto silently refreshed data or merge a stale buffer. Assignment edits use same captured full snapshot/hash and one atomic save; prompt+assignment edit in Workflows uses one dirty owner and one save (MarkdownEditor toolbarAccessory/owning composition where needed), cancel restores loaded snapshot, switching resource/category/destination uses existing dirty-navigation confirmation. Shared prompt edit affects all referencing keys visibly; assignment edit affects only selected key. On 409 preserve attempted buffer and show conflict/current source; reload/discard explicitly before retry, no automatic overwrite. No second editor or independent per-resource revision store.

First new Run admission writes `instructions/binding.json` under exact Run evidence before linking it using existing Order-only PROVIDER_DIAGNOSTICS_RECORDED within the same SQLite transaction as Run creation/controlling state. Strict versioned binding schema: {version:1,workItemId,approvalId:null|ApprovalId,executionTaskId:null|ExecutionTaskId,runId,baselineCommit,configurationSha256,origin:"NEW_STAGE"|"NEW_TASK"|"LEGACY_FIRST_ADMISSION",legacyPredecessorRunId:null|RunId,legacyTriggerEventId:null|RunEventId,methods:[{kind,stage,role,qa,prompt:{id,sha256,markdown},skills:[{id,sha256,markdown,selection:"REQUIRED"|"CONDITIONAL",matches:[{projectId,concernId}]}]}]}. Exact source text SHA is sha256Text(markdown); binding evidence SHA from writeRunEvidence. Stage binds one method; task binds five ordinary/linked role variants selected for signed facts (Builder, Reviewer, Remediator, QA Reviewer, QA Remediator). Deduplicate same skill by ID; required wins reason, matches sorted exact; no whole unrelated catalog retained. Origin/legacy fields consistent with exact existing history, require non-null predecessor for legacy prior work, exact trigger where present. Existing Run.contextHash remains authority identity, method binding digest is the referenced evidence SHA. Every subsequent Run writes `instructions/binding-reference.json` with {version:1,runId,workItemId,approvalId,executionTaskId,rootRunId,binding:EvidenceRef,kind,stage,role,qa}; validate reference to unique root evidence event and exact WorkItem/Approval/task/baseline/method key via readEvidenceRef; never read path supplied by agent or fallback to current defaults. Root Run itself uses its exact method key. For stage human reply retain same root. Use same transaction for new Run + linked evidence event; if filesystem write succeeds but transaction rolls back, orphan bytes are unreferenced and never used; if evidence write/link fails, roll back admission before effect. Existing same-Run event read restriction remains; UI opens root evidence using its exact root Run ID or current Run's reference, not a widened arbitrary file read. If a failure occurs after admission and before dispatch, existing interruption/precondition recovery validates retained evidence before any new turn. No new SQLite schema/table. For legacy QA/Resume use D05.3 exact admission and reference chain rules; no silent historical repair. Existing provider-emittable event allowlist must continue excluding Order-generated diagnostic events.

#### D05.4 — Existing LLM invocation integration

Retain stage.ts stagePrompt and execution.ts executionPrompt as respective assembly owners, run.ts renderArtifacts for canonical context, existing providerOutputContract, scope/permission and RunEvent validation. Keep stageDecisionText's mandatory authority bounds and stageConformanceQuestions' mandatory review predicates code-owned; move only editable professional approach prose into D05.7. Preserve mandatory role and QA constraints, no-op/checkpoint and reviewer output semantics; delete only demonstrated duplicate non-governing method text. Add D01.2 mandatory conformance checks independently of edited prompts/skills. Mechanical decision bounds, exact output bindings, signed-task schema, mandatory conformance predicates, allowed outcomes, no-op/checkpoint and QA assessment contracts remain generated from existing canonical owners and not editable. Do not duplicate these constraints inside skills. On new invocation: (1) resolve exact existing context using D02; (2) resolve retained/current method binding as above, render step prompt and selected Markdown method text once as separately labelled non-authority instructions; (3) existing exact work/role/evidence payload and resolved canonical material; (4) shell appends existing machine output contract and sends through existing runOpenCodeTurn. No arbitrary template interpolation or prompt DSL, autonomous agent dispatch, new tools, scripts or network fetch. Source-screened native-format upstream skills are adapted as owned Markdown text, not installed as native tools. Existing Console Library and MCP permissions remain unchanged; expose actual observed native IDs separately if available, never label them as assigned/used managed methods or claim hidden provider system prompts. This is the narrow F05 interpretation; native skill registration/import is explicitly excluded from this release addendum unless separately requested and proved necessary.

Checkpoint turn, human reply, operational retry and format-repair use existing exact causal input and current role binding. For new session render selected method material once; same-session continuation retains existing method context and does not repeat method bytes unless existing context reconstruction requires full prompt (then render the same bound material, never new defaults). Preserve actual mandatory context and output rules; do not redesign stage conversation history/compaction. Checkpoint and format-only repair are mechanical, not separately editable steps. Capture **actual final Order request text** including appended output contract and format-repair request at existing shell runOpenCodeTurn/promptWithReconciliation boundary, not a later reconstructed approximation. Existing callback/evidence path records exact Run, trigger event, deterministic provider prompt ID, method binding digest and exact outgoing text in protected Run evidence prior to transport; mark prepared, then record confirmed submission only on observed transport acknowledgment/existing prompt reconciliation, otherwise explicitly unconfirmed/failed. Retransmission same ID and bytes; no duplicate controlling evidence or claim of provider acceptance from preparation. Persist actual submitted text under existing EvidenceRef access, not activity stream, global logs or new audit dashboard; do not include provider secrets/headers/environment. Existing diagnostic redaction remains; if protected content cannot safely be exposed, show unavailable/redacted with explicit distinction rather than claim exact full text. Historical unrecorded invocations remain honestly unavailable.

##### D05.4a — Exact outgoing evidence and reconciliation (G10)

Extend the existing shell `runOpenCodeTurn` → `runPromptToText` → `promptWithReconciliation` call path with one typed awaited Order-owned capture callback, using existing onDiagnostics/onActivity integration style; no new provider API/harness. Capture at the final `session.prompt({sessionID,id,text})` boundary for productive and format repair separately, using existing openCodePromptId and formatRepairPromptId. Before first transport call persist exact UTF-8 text at `provider/<promptId>/request.txt` and strict `prepared.json` {version:1,runId,triggeringRunEventId,providerSessionId,promptId,kind:"PRODUCTIVE"|"FORMAT_REPAIR",rootRunId,bindingSha256,request:EvidenceRef}; link both in Order-only diagnostic event and await successful custody before network. On acknowledged client.session.prompt success write `submitted.json` with {version:1,runId,promptId,status:"CONFIRMED",preparedSha256}; link event once. If both existing transport attempts throw, link `submission-unconfirmed.json` with same fields/status:"UNCONFIRMED"; never assert non-submission or fabricate confirmation. Retry uses exact same promptId/text and existing prepared evidence (verify SHA, no overwrite). If observed exact final context contains admitted user message ID and identical text, may append existing confirmation evidence if not already recorded; if only ID is observable, report acknowledgment separately, not exact provider text verification. On crash after prepared, no terminal marker is explicitly UNCONFIRMED; do not resend on startup except existing exact transport reconciliation in the live invocation. No invented new provider query. On evidence write failure before send, existing invocation precondition failure prevents effect; after send, preserve prepared and classify actual uncertainty through existing failure/recovery, never advance candidate on missing required evidence. Currentness fence at existing Run owner before controlling mutation; late evidence may document actual historical attempt only and cannot resurrect task or authorize output. Existing provider diagnostics path `provider/<promptId>/diagnostic.json` remains unchanged and separate. Existing EvidenceRef retrieval verifies linked bytes. No copy to logs, no hidden provider system prompt claim; actual sent Order text and exact observed native IDs only. Use existing access protections, do not capture credentials/headers/environment; any redacted/unavailable text is explicitly labelled rather than claimed exact. Native capability IDs are observed from admitted server binding where available, distinct from managed Markdown. Historical unrecorded prompts remain unavailable.

#### D05.5 — Two Settings destinations and existing Run inspection

| Surface | Exact minimum interaction and state |
|---|---|
| Settings → Skills | Existing Settings navigation/layout; shipped skill list by name/discipline, select exact skill, existing Markdown editor Edit/Preview/Split as width allows, Save/Cancel, current content identity and saved/error/conflict. No assignment editing, reverse mapping, new-skill creation/deletion/import or arbitrary repository editing. |
| Settings → Workflows | Existing category list from schema catalog, admitted step/role list only, exact selected prompt editor and referenced skill list. Required/conditional add/remove reference from shipped catalog; conditional uses exact configured project and manifest concern selector (show unavailable/stale reference explicitly). Shared prompt edit indicates other referencing steps before save. Save/Cancel same expected-hash boundary; no lifecycle sequence, graph, permissions or runtime settings edit. |
| Existing selected Run Technical Context/Evidence | Show step/category/role, bound method identity and selected skill IDs/digests/reasons; distinguish managed text from observed native capabilities. Open exact binding and actual prepared/confirmed/unconfirmed submitted turn bytes by existing EvidenceViewer, read-only. Exact Run/turn selection and historical/unrecorded states; no edit in evidence; optional navigate to current default in Settings, not historical rewrite. |

Reuse SettingsWorkspace/SettingsSection routing, WorkbenchSettingsLayout, WorkbenchMasterDetail where existing geometry fits, MarkdownEditor/MarkdownSourceEditor, WorkItemContext, EvidenceViewer, existing query/invalidation and dirty-navigation/keyboard/theme/responsive components. No new top-level navigation, tabs outside existing Settings, matrix editor or duplicate Technical Context. Actual rendered screens, state/conflict/dirty and exact route/selector bindings must be confirmed against accepted UAT component owners. Existing signed WorkItem Markdown editor authorization is not widened to arbitrary authority files; new edit operation limited to application method resources.

#### D05.6 — Qualification, boundaries and readiness

Use research shortlist as prior art only. D05.7 supplies exact independently authored initial texts and assignments for review/qualification; no copying or third-party dependency. Admit the exact content during DESIGN before sign-off, with any evidence-based refinement adopted there, never delegated to worker. Existing verification owners test every category/step/role variant; actual productive prompt, deterministic reference selection, no duplicate injection, exact fresh/default/edit/conflict, current/retained binding across concurrent roles/retry/QA/restart, fail-closed corruption, exact submitted evidence and existing mechanical boundaries. Use existing productive certification and matched representative quality/context tests from research; no new benchmark engine. Validate actual package resource inclusion, upgrade retention, typed configuration/auth and rendered two Settings views/selected Run. Original F01–F04 unchanged; F03 performance test includes method bytes, not just authority material. No expanded requirements, work packages, runtime/provider model or generic infrastructure. Owner adoption/qualification of the supplied exact prose, accepted-source transport/evidence integration, pinned-runtime and rendered proof remain readiness blockers, not implied complete by this design. If proven incompatibility requires different ownership/contract, return to DESIGN; no speculative additions.

#### D05.7 — Exact initial authored resource (G07)

The following JSON is the sole exact change-specific default-content payload, to be realized byte-for-byte (UTF-8, LF, final LF) as the shipped `resources/agent-instructions.json` under A01 after admission. It contains 12 independently authored method skills, 13 shared or kind-specific prompt resources, and 22 independent category/step/role/QA assignments. No external skill text, code, scripts or unlicensed adaptation is included; the prior-art shortlist informs professional principles only. No external dependency is required. The exact text is a proposed DESIGN decision ready for review and qualification, not evidence of measured best-practice quality or admitted P3/P4/P6 authority. Changes required by qualification must be adopted here and reviewed before implementation, never invented by the worker. The existing canonical mandatory decision rules, conformance questions, task/event contract, permissions and output protocol remain separate and unchanged except for approved F01/F02 changes. IDs, names and assignment keys are fixed in v1; operator may edit Markdown and assignment references, including required/conditional selection; no new resource creation. The conditional seed set uses only verified Order project `order` concerns `ui`, `daemon`, `shell`; no `core`, DevOps or documentation mapping is inferred. Generic methods work without project configuration; deliberate specialist assignment is available for actual concerns.

```json
{
  "version": 1,
  "skills": [
    {
      "id": "research",
      "name": "Research",
      "markdown": "# Research\n\nRead the actual subject and its governing sources before forming a conclusion. Separate direct observation, supported inference and unknowns. For failures, establish expected versus observed behavior, trace the causal chain to the earliest responsible boundary, and test competing explanations against evidence. Record exact evidence locations, limitations and disconfirming facts. Do not treat a workaround or downstream symptom as root cause.\n"
    },
    {
      "id": "requirements",
      "name": "Requirements engineering",
      "markdown": "# Requirements engineering\n\nIdentify the intended user or operational outcome and the initiating problem. Express the minimum observable behavior, scope, exclusions, failure and negative cases, and acceptance evidence. Compare each change to the current governing requirement; distinguish a new requirement from an existing one. Resolve material ambiguities with the owning authority rather than prescribing a technical solution. Check bidirectional coverage and contradictions.\n"
    },
    {
      "id": "architecture",
      "name": "Solution architecture",
      "markdown": "# Solution architecture\n\nInspect existing owners, interfaces, state, dependencies, effect boundaries and verification before proposing change. Compare no change, reuse, correction, and minimum extension in that order; justify any new responsibility. Trace decisions to requirements and specify data, identity, failure, compatibility, downstream consumers and verification. Keep pure decisions separate from external effects where required by project authority. Do not choose a pattern or technology merely by preference.\n"
    },
    {
      "id": "planning",
      "name": "Implementation planning",
      "markdown": "# Implementation planning\n\nTranslate resolved requirements and design into the smallest cohesive executable units. For each unit specify objective, scope/exclusions, existing owner, expected production/test changes, exact dependencies and completion evidence. Test independence against the actual starting baseline and semantic/effect overlap; keep coupled changes together and justify ordering edges. Avoid repeating unrelated authority or verification. Trace every outcome to work or an explicit no-change disposition; return unresolved design to its owner.\n"
    },
    {
      "id": "engineering",
      "name": "Engineering",
      "markdown": "# Engineering\n\nRead the assigned task, applicable sources and actual baseline. Establish whether the outcome already holds before changing anything. Modify the existing owning implementation with the minimum sufficient changes; preserve contracts, types, cohesion, dependencies and relevant unaffected behavior. Use the project's prescribed tests and checkpoints, inspect the actual diff and record evidence of outcomes and limitations. Do not compensate for an upstream specification defect with local workarounds.\n"
    },
    {
      "id": "backend",
      "name": "Backend engineering",
      "markdown": "# Backend engineering\n\nTrace input, canonical identity, invariants, data ownership and output across actual boundaries. Check validation, transaction atomicity, concurrency, retries, cancellation, idempotence, failure and resource lifetime wherever material. Reuse existing persistence, transport and effect mechanisms; preserve authorization and data isolation. Evaluate error and race paths with targeted evidence, not successful examples alone.\n"
    },
    {
      "id": "ux-design",
      "name": "UX/UI design",
      "markdown": "# UX/UI design\n\nIdentify the user task, decision and information needed at each point. Inspect actual screens, component patterns and design authority before designing changes. Preserve established navigation and visual hierarchy; define meaningful empty, loading, error, disabled, current and historical states. Consider keyboard/focus, accessibility, responsive layout and feedback. Prefer the smallest coherent interaction extension and verify the rendered user journey.\n"
    },
    {
      "id": "ui-engineering",
      "name": "UI implementation",
      "markdown": "# UI implementation\n\nTrace the exact domain state, query identity, selected resource and permitted actions to the existing component owner. Reuse primitives, theme, interaction patterns and existing data/cache behavior. Handle pending, stale, conflict, error and historical observations without optimistic false authority or retargeted actions. Verify actual rendering, keyboard/focus, responsive behavior and event wiring; do not duplicate domain decisions in UI state.\n"
    },
    {
      "id": "devops",
      "name": "DevOps",
      "markdown": "# DevOps\n\nIdentify the exact environment, build inputs, pinned dependencies, configuration, identity and deployment boundary. Favor reproducible and reversible changes; check isolation, permissions, secret handling, startup/shutdown, health, rollback and failure recovery. Verify actual packaged or deployed behavior using the project's admitted procedure. Do not infer authorization to publish, deploy or modify credentials from a technical task.\n"
    },
    {
      "id": "documentation",
      "name": "Technical documentation",
      "markdown": "# Technical documentation\n\nRead the exact current governing document and its dependent references. Locate the single owner of each proposition; amend the owner, reference it from consumers and remove contradictory or redundant copies. Preserve terminology, scope, versioned identities, history and exact traceability. Distinguish desired behavior from implementation evidence and unresolved findings. Check downstream readers, templates and references for consistency; avoid gratuitous restatement.\n"
    },
    {
      "id": "qa",
      "name": "Quality assurance",
      "markdown": "# Quality assurance\n\nTrace the required user or operational outcome to observable acceptance criteria. Reproduce each reported finding against the exact admitted candidate and conditions; distinguish a verified correction, a non-reproduced issue, an upstream defect and an unresolved failure using actual evidence. Cover applicable negative and regression cases. Do not conflate a passing check with acceptance or make a human disposition.\n"
    },
    {
      "id": "qc",
      "name": "Quality control",
      "markdown": "# Quality control\n\nIndependently inspect the actual candidate and its governing requirements, design, scope and verification evidence. Trace each material change to an obligation; check correctness, failure paths, regression, ownership, minimum change and exact evidence identity. Identify the earliest responsible owner of a defect. Distinguish proven pass from missing proof; do not edit, broaden scope or certify on another agent's assertion.\n"
    }
  ],
  "prompts": [
    {
      "id": "change-r1",
      "name": "Change research",
      "markdown": "# Change research\n\nUse the WorkItem source, current research draft, resolved authority and observed repository evidence to establish the problem, existing reusable capability and material gaps. Identify unresolved facts and the applicable existing R1 outcome. Do not decide product behavior, architecture or implementation.\n"
    },
    {
      "id": "defect-r1",
      "name": "Defect research",
      "markdown": "# Defect research\n\nUse the reported expected and observed behavior, failure evidence and resolved authority to establish the causal defect and its earliest responsible owner. Explain reproduction, affected boundaries and gaps; report the applicable R1 outcome without implementing a correction.\n"
    },
    {
      "id": "investigation-r1",
      "name": "Investigation research",
      "markdown": "# Investigation research\n\nAnswer the exact investigation question using admitted sources and direct evidence. State the supported findings, limits and unresolved facts, and produce the existing R1 result; do not turn an investigation into a delivery plan.\n"
    },
    {
      "id": "audit-r1",
      "name": "Audit research",
      "markdown": "# Audit research\n\nEvaluate the specified subject against the admitted governing criteria. Record exact compliant and noncompliant evidence, material omissions and uncertainty, and use the existing audit outcome. Do not change the subject or invent new criteria.\n"
    },
    {
      "id": "r2",
      "name": "Functional requirements",
      "markdown": "# Functional requirements\n\nInterpret the admitted WorkItem intent and R1 findings against resolved product authority. Produce the exact existing R2 document with required dispositions, scope, acceptance and failure behavior. Identify unresolved owner decisions; do not decide technical design.\n"
    },
    {
      "id": "design",
      "name": "Solution design",
      "markdown": "# Solution design\n\nInterpret the accepted requirements, research and governing technical sources. Produce the minimum sufficient technical solution at existing owners, with precise integration, preservation, failure and verification obligations. Return conflicting functional intent to its owner.\n"
    },
    {
      "id": "plan",
      "name": "Implementation planning",
      "markdown": "# Implementation planning\n\nInterpret the admitted requirements, design, exact governing sources and project verification. Produce the existing PLAN document and task block with all required scope, references, dependencies, forecast, checkpoints and proof. Maximize safe baseline-independent work without inventing material dependencies; return unresolved decisions upstream.\n"
    },
    {
      "id": "r3",
      "name": "Readiness review",
      "markdown": "# Readiness review\n\nIndependently assess the exact current lifecycle package, task definitions and authority. Challenge completeness, traceability, ownership, feasibility, independence, unnecessary scope and verification. Emit the existing readiness verdict or exact return; never rewrite the package or infer readiness from a prior claim.\n"
    },
    {
      "id": "builder",
      "name": "Implementation",
      "markdown": "# Implementation\n\nUse the exact signed task, admitted baseline, selected governing material and causal checkpoint inputs. Determine whether the assigned outcome already holds, otherwise implement the authorized change within scope. Follow the existing no-op, checkpoint, evidence and terminal output rules; do not redesign.\n"
    },
    {
      "id": "reviewer",
      "name": "Implementation review",
      "markdown": "# Implementation review\n\nUse the exact replayed candidate, signed task, forecast, applicable authority and validation evidence. Independently evaluate correctness, semantic ownership, scope, forecast deviation and minimum change. Report the existing review outcome with the required evidence; do not edit.\n"
    },
    {
      "id": "remediator",
      "name": "Remediation",
      "markdown": "# Remediation\n\nUse the exact triggering failure, replayed candidate and signed task. Correct only the established repairable failure at its responsible implementation boundary; preserve existing scope and contracts. Report the required evidence or exact upstream blocker; do not redesign.\n"
    },
    {
      "id": "qa-reviewer",
      "name": "QA review",
      "markdown": "# QA review\n\nUse the exact linked QA submission, reported findings, replayed member candidate, task criteria and verified evidence. Independently assess each finding and the ordinary review obligations. Preserve exact lineage and use the existing QA assessment and review outcome; do not edit or make a human decision.\n"
    },
    {
      "id": "qa-remediator",
      "name": "QA remediation",
      "markdown": "# QA remediation\n\nUse the exact linked QA failure trigger, immutable submitted findings, replayed candidate and signed task. Correct only the proven repairable failure; retain finding-specific evidence and return upstream when required. Do not issue reviewer assessments or human dispositions.\n"
    }
  ],
  "assignments": [
    {
      "kind": "CHANGE",
      "stage": "R1",
      "role": "STAGE",
      "qa": false,
      "promptId": "change-r1",
      "required": [
        "research"
      ],
      "conditional": [
        {
          "skillId": "backend",
          "projectId": "order",
          "concernId": "daemon"
        },
        {
          "skillId": "backend",
          "projectId": "order",
          "concernId": "shell"
        },
        {
          "skillId": "ux-design",
          "projectId": "order",
          "concernId": "ui"
        }
      ]
    },
    {
      "kind": "CHANGE",
      "stage": "R2",
      "role": "STAGE",
      "qa": false,
      "promptId": "r2",
      "required": [
        "requirements"
      ],
      "conditional": [
        {
          "skillId": "ux-design",
          "projectId": "order",
          "concernId": "ui"
        }
      ]
    },
    {
      "kind": "CHANGE",
      "stage": "DESIGN",
      "role": "STAGE",
      "qa": false,
      "promptId": "design",
      "required": [
        "architecture"
      ],
      "conditional": [
        {
          "skillId": "backend",
          "projectId": "order",
          "concernId": "daemon"
        },
        {
          "skillId": "backend",
          "projectId": "order",
          "concernId": "shell"
        },
        {
          "skillId": "ux-design",
          "projectId": "order",
          "concernId": "ui"
        }
      ]
    },
    {
      "kind": "CHANGE",
      "stage": "PLAN",
      "role": "STAGE",
      "qa": false,
      "promptId": "plan",
      "required": [
        "planning"
      ],
      "conditional": [
        {
          "skillId": "backend",
          "projectId": "order",
          "concernId": "daemon"
        },
        {
          "skillId": "backend",
          "projectId": "order",
          "concernId": "shell"
        },
        {
          "skillId": "ux-design",
          "projectId": "order",
          "concernId": "ui"
        }
      ]
    },
    {
      "kind": "CHANGE",
      "stage": "R3",
      "role": "STAGE",
      "qa": false,
      "promptId": "r3",
      "required": [
        "planning",
        "qc"
      ],
      "conditional": [
        {
          "skillId": "backend",
          "projectId": "order",
          "concernId": "daemon"
        },
        {
          "skillId": "backend",
          "projectId": "order",
          "concernId": "shell"
        },
        {
          "skillId": "ux-design",
          "projectId": "order",
          "concernId": "ui"
        }
      ]
    },
    {
      "kind": "CHANGE",
      "stage": "EXECUTION",
      "role": "BUILDER",
      "qa": false,
      "promptId": "builder",
      "required": [
        "engineering"
      ],
      "conditional": [
        {
          "skillId": "backend",
          "projectId": "order",
          "concernId": "daemon"
        },
        {
          "skillId": "backend",
          "projectId": "order",
          "concernId": "shell"
        },
        {
          "skillId": "ui-engineering",
          "projectId": "order",
          "concernId": "ui"
        }
      ]
    },
    {
      "kind": "CHANGE",
      "stage": "EXECUTION",
      "role": "REVIEWER",
      "qa": false,
      "promptId": "reviewer",
      "required": [
        "qc"
      ],
      "conditional": [
        {
          "skillId": "backend",
          "projectId": "order",
          "concernId": "daemon"
        },
        {
          "skillId": "backend",
          "projectId": "order",
          "concernId": "shell"
        },
        {
          "skillId": "ui-engineering",
          "projectId": "order",
          "concernId": "ui"
        },
        {
          "skillId": "ux-design",
          "projectId": "order",
          "concernId": "ui"
        }
      ]
    },
    {
      "kind": "CHANGE",
      "stage": "EXECUTION",
      "role": "REMEDIATOR",
      "qa": false,
      "promptId": "remediator",
      "required": [
        "engineering"
      ],
      "conditional": [
        {
          "skillId": "backend",
          "projectId": "order",
          "concernId": "daemon"
        },
        {
          "skillId": "backend",
          "projectId": "order",
          "concernId": "shell"
        },
        {
          "skillId": "ui-engineering",
          "projectId": "order",
          "concernId": "ui"
        }
      ]
    },
    {
      "kind": "CHANGE",
      "stage": "EXECUTION",
      "role": "REVIEWER",
      "qa": true,
      "promptId": "qa-reviewer",
      "required": [
        "qa",
        "qc"
      ],
      "conditional": [
        {
          "skillId": "backend",
          "projectId": "order",
          "concernId": "daemon"
        },
        {
          "skillId": "backend",
          "projectId": "order",
          "concernId": "shell"
        },
        {
          "skillId": "ui-engineering",
          "projectId": "order",
          "concernId": "ui"
        },
        {
          "skillId": "ux-design",
          "projectId": "order",
          "concernId": "ui"
        }
      ]
    },
    {
      "kind": "CHANGE",
      "stage": "EXECUTION",
      "role": "REMEDIATOR",
      "qa": true,
      "promptId": "qa-remediator",
      "required": [
        "engineering",
        "qa"
      ],
      "conditional": [
        {
          "skillId": "backend",
          "projectId": "order",
          "concernId": "daemon"
        },
        {
          "skillId": "backend",
          "projectId": "order",
          "concernId": "shell"
        },
        {
          "skillId": "ui-engineering",
          "projectId": "order",
          "concernId": "ui"
        },
        {
          "skillId": "ux-design",
          "projectId": "order",
          "concernId": "ui"
        }
      ]
    },
    {
      "kind": "DEFECT",
      "stage": "R1",
      "role": "STAGE",
      "qa": false,
      "promptId": "defect-r1",
      "required": [
        "research"
      ],
      "conditional": [
        {
          "skillId": "backend",
          "projectId": "order",
          "concernId": "daemon"
        },
        {
          "skillId": "backend",
          "projectId": "order",
          "concernId": "shell"
        },
        {
          "skillId": "ux-design",
          "projectId": "order",
          "concernId": "ui"
        }
      ]
    },
    {
      "kind": "DEFECT",
      "stage": "R2",
      "role": "STAGE",
      "qa": false,
      "promptId": "r2",
      "required": [
        "requirements"
      ],
      "conditional": [
        {
          "skillId": "ux-design",
          "projectId": "order",
          "concernId": "ui"
        }
      ]
    },
    {
      "kind": "DEFECT",
      "stage": "DESIGN",
      "role": "STAGE",
      "qa": false,
      "promptId": "design",
      "required": [
        "architecture"
      ],
      "conditional": [
        {
          "skillId": "backend",
          "projectId": "order",
          "concernId": "daemon"
        },
        {
          "skillId": "backend",
          "projectId": "order",
          "concernId": "shell"
        },
        {
          "skillId": "ux-design",
          "projectId": "order",
          "concernId": "ui"
        }
      ]
    },
    {
      "kind": "DEFECT",
      "stage": "PLAN",
      "role": "STAGE",
      "qa": false,
      "promptId": "plan",
      "required": [
        "planning"
      ],
      "conditional": [
        {
          "skillId": "backend",
          "projectId": "order",
          "concernId": "daemon"
        },
        {
          "skillId": "backend",
          "projectId": "order",
          "concernId": "shell"
        },
        {
          "skillId": "ux-design",
          "projectId": "order",
          "concernId": "ui"
        }
      ]
    },
    {
      "kind": "DEFECT",
      "stage": "R3",
      "role": "STAGE",
      "qa": false,
      "promptId": "r3",
      "required": [
        "planning",
        "qc"
      ],
      "conditional": [
        {
          "skillId": "backend",
          "projectId": "order",
          "concernId": "daemon"
        },
        {
          "skillId": "backend",
          "projectId": "order",
          "concernId": "shell"
        },
        {
          "skillId": "ux-design",
          "projectId": "order",
          "concernId": "ui"
        }
      ]
    },
    {
      "kind": "DEFECT",
      "stage": "EXECUTION",
      "role": "BUILDER",
      "qa": false,
      "promptId": "builder",
      "required": [
        "engineering"
      ],
      "conditional": [
        {
          "skillId": "backend",
          "projectId": "order",
          "concernId": "daemon"
        },
        {
          "skillId": "backend",
          "projectId": "order",
          "concernId": "shell"
        },
        {
          "skillId": "ui-engineering",
          "projectId": "order",
          "concernId": "ui"
        }
      ]
    },
    {
      "kind": "DEFECT",
      "stage": "EXECUTION",
      "role": "REVIEWER",
      "qa": false,
      "promptId": "reviewer",
      "required": [
        "qc"
      ],
      "conditional": [
        {
          "skillId": "backend",
          "projectId": "order",
          "concernId": "daemon"
        },
        {
          "skillId": "backend",
          "projectId": "order",
          "concernId": "shell"
        },
        {
          "skillId": "ui-engineering",
          "projectId": "order",
          "concernId": "ui"
        },
        {
          "skillId": "ux-design",
          "projectId": "order",
          "concernId": "ui"
        }
      ]
    },
    {
      "kind": "DEFECT",
      "stage": "EXECUTION",
      "role": "REMEDIATOR",
      "qa": false,
      "promptId": "remediator",
      "required": [
        "engineering"
      ],
      "conditional": [
        {
          "skillId": "backend",
          "projectId": "order",
          "concernId": "daemon"
        },
        {
          "skillId": "backend",
          "projectId": "order",
          "concernId": "shell"
        },
        {
          "skillId": "ui-engineering",
          "projectId": "order",
          "concernId": "ui"
        }
      ]
    },
    {
      "kind": "DEFECT",
      "stage": "EXECUTION",
      "role": "REVIEWER",
      "qa": true,
      "promptId": "qa-reviewer",
      "required": [
        "qa",
        "qc"
      ],
      "conditional": [
        {
          "skillId": "backend",
          "projectId": "order",
          "concernId": "daemon"
        },
        {
          "skillId": "backend",
          "projectId": "order",
          "concernId": "shell"
        },
        {
          "skillId": "ui-engineering",
          "projectId": "order",
          "concernId": "ui"
        },
        {
          "skillId": "ux-design",
          "projectId": "order",
          "concernId": "ui"
        }
      ]
    },
    {
      "kind": "DEFECT",
      "stage": "EXECUTION",
      "role": "REMEDIATOR",
      "qa": true,
      "promptId": "qa-remediator",
      "required": [
        "engineering",
        "qa"
      ],
      "conditional": [
        {
          "skillId": "backend",
          "projectId": "order",
          "concernId": "daemon"
        },
        {
          "skillId": "backend",
          "projectId": "order",
          "concernId": "shell"
        },
        {
          "skillId": "ui-engineering",
          "projectId": "order",
          "concernId": "ui"
        },
        {
          "skillId": "ux-design",
          "projectId": "order",
          "concernId": "ui"
        }
      ]
    },
    {
      "kind": "INVESTIGATION",
      "stage": "R1",
      "role": "STAGE",
      "qa": false,
      "promptId": "investigation-r1",
      "required": [
        "research"
      ],
      "conditional": [
        {
          "skillId": "backend",
          "projectId": "order",
          "concernId": "daemon"
        },
        {
          "skillId": "backend",
          "projectId": "order",
          "concernId": "shell"
        },
        {
          "skillId": "ux-design",
          "projectId": "order",
          "concernId": "ui"
        }
      ]
    },
    {
      "kind": "AUDIT",
      "stage": "R1",
      "role": "STAGE",
      "qa": false,
      "promptId": "audit-r1",
      "required": [
        "research",
        "qc"
      ],
      "conditional": [
        {
          "skillId": "backend",
          "projectId": "order",
          "concernId": "daemon"
        },
        {
          "skillId": "backend",
          "projectId": "order",
          "concernId": "shell"
        },
        {
          "skillId": "ux-design",
          "projectId": "order",
          "concernId": "ui"
        }
      ]
    }
  ]
}
```

## Contracts/state/data-flow changes

Current signed PLAN -> existing materialized tasks -> existing eligibility -> bounded atomic admission -> independent existing task Run/role loop -> existing task proof -> existing aggregate candidate-set Acceptance. Preserve immutable approval/candidate histories. No migration, dependency schema or persisted state/event addition asserted; the existing execution Resume command body and tick acknowledgment semantics, plus D05's bounded configuration GET/PUT and existing evidence carrier extension, are the necessary command/contract deltas. If an exact required missing fact or command is demonstrated, document why reuse fails and resolve minimal canonical change before PLAN.

### Integration impact inventory (investigate, not mandatory mutation)

| ID | Boundary and existing owner | Preliminary disposition / required evidence |
|---|---|---|
| I01 | P2/P3/PLAN/R3/templates | EXTEND only serial clauses and parallel decomposition/readiness law; existing task grammar reused. |
| I02 | Approval/task reconstruction, core/contracts, SQLite | REUSE; prove plural materialization and exact scope/currentness. |
| I03 | coordinator/execution/runtime, scheduler/automatic/manual/QA ingress | EXTEND singleton removal, bounded dispatch and exact continuation. |
| I04 | OpenCode, Run/provider map and permission | REUSE per-process/session mechanism; EXTEND delayed admission fencing/cleanup at Order owner; prove shared store and exact native tool/session effects. No new pin presumed. |
| I05 | Git workspace, capture/replay | REUSE; verify isolated same/different repo effects. No composition expansion. |
| I06 | validation/checkpoint/gate environment | REUSE V0–V7; extend only concurrent effect isolation and exact evidence admission. |
| I07 | lifecycle/cancel/resume/restart/Acceptance | EXTEND singular aggregate/current-owner assumptions; preserve candidate-set/QA semantics. |
| I08 | SQLite/storage/upgrade | REUSE; inspect uniqueness constraints and historical semantics; no assumed migration. |
| I09 | Settings/config/readiness | EXTEND existing readiness/admission and lifetime guards for narrowed tick lock; CHECK bounded default and necessary resource exclusion only. No UI/config expansion for F01; F05's bounded Settings/config extension is D05. |
| I10 | HTTP/CLI | EXTEND tick acknowledgment semantics and existing execution Resume body as specified; reuse start/cancel and stage Resume. |
| I11 | PLAN/readiness/approval UI | REUSE unless existing signed task inspection insufficient. |
| I12 | Queue/app shell | EXTEND existing row/status only if needed; no header change. |
| I13 | Implementation UI/core projections | EXTEND exact task detail, active/blocker visibility and commands. |
| I14 | Acceptance/Context/Evidence/Complete | REUSE; correct actual singular consumers and D05 exact instruction/turn inspection only. |
| I15 | Existing components/theme/reference atlas | REUSE; update impacted derived captures and assertions only. |
| I16 | Existing required productive certification | EXTEND targeted concurrency and context/performance scenarios and fixed Drive instance correlation for actual parallel providers; no new harness architecture. |
| I17 | Canonical refs/catalog/installation/delivery | CHECK exact changed semantics, update only affected pins/material; preserve existing delivery. |
| I18 | Existing prompt/skill defaults, admission, editing and exact turn evidence | EXTEND D05 bounded configuration, existing admission/prompt/evidence and Settings/Markdown; verify accepted-source exact consumers and package. |

Post-UAT investigation must prove each disposition against actual producer/carrier/consumer and effects, including negative paths. CHECK is unresolved, not authorization; settle as REUSE/EXTEND/NOT IMPACTED. Any extension must trace to F01–F05 or existing binding invariant and show why no-change/reuse is insufficient.

## Decisions/rationale/rejected alternatives

Reject second scheduler, dependency composition/propagation, new task model, generic resource engine, new state/persistence/telemetry subsystem and expanded UI beyond D04/D05 as unsupported by minimum scope. Keep existing architecture. D01.1–D04.2 resolve candidate bounded capacity, command and context decisions from inspected source; confirm exact successor compatibility and actual provider/gate/render feasibility before admission. Do not invent technical design beyond necessary deltas.

## Compatibility/preservation

Preserve existing task/schema semantics, retained approval and evidence, permission/scope, candidate-set review, UAT correction and all unrelated canonical functionality. No code change purely for cleanup or speculative future support.

## Failure behavior

Exact task-local effects must not affect other tasks, except actual approval-wide authority failure. Existing classification, budgets and governing return retained; no new failure taxonomy. Reject missing/unsafe scope, currentness and proof; stop on unresolvable semantic conflict.

## Validation obligations

Targeted actual overlap at both dimensions, dependency/capacity/duplicate checks, isolated workspaces/provider/gate effects, scoped failure/cancel/restart, aggregate/Acceptance races, minimal context/full closure integrity and existing Workbench exact action identity; matched serial/concurrent workload and prompt economy. Reuse post-UAT mandatory verification; no new certification framework. Final DESIGN must prove actual affected edges before signed PLAN. Research E13–E29 bind the explicit end-to-end audit corrections; use the accepted post-UAT successor to confirm/refine them. F05 is the sole additional operator-directed requirement; D05 specifies exact candidate content/contracts and integration, pending accepted-source confirmation, qualification and admission.
