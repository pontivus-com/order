<!-- Order template: change-design-v2; authority: GW-DOC-LIFECYCLE-CONTEXT-V2, GW-DOC-TECHNICAL-ARCHITECTURE-V2 -->

# Minimum-delta solution design — preparatory direction

**Status:** F01–F06 technical design retained for integrated implementation under the Work request. Research E01–E40 is revision-bound evidence; D05.7's exact resource payload remains unchanged.

## Requirement-to-solution map

| Design obligation | Requirement | Minimum extension |
|---|---|---|
| D01 | F01,F02 | Existing task dependency/approval semantics and bounded concurrent dispatch |
| D02 | F03 | Existing authority projection narrowed to task/role |
| D03 | F01 | Existing lifecycle, validation, recovery and candidate-set integrity under overlap |
| D04 | F04 | Existing Workbench, exact commands and projections |
| D05 | F05 | Independent skill and workflow assignment resources, existing prompt composition, exact evidence and two Settings destinations |
| D06 | F06 | Optional per-assignment model reference on the existing instruction configuration, centralized default inheritance, retained effective selection, exact provider admission and read-only affected-work readiness |

## Canonical owner/affected boundaries

Amend only actual contradictory propositions in GW-DOC-SYSTEM-BRIEF, GW-DOC-WORK-LIFECYCLE, GW-DOC-EXECUTION-CONTROL-PLANE, GW-DOC-TECHNICAL-ARCHITECTURE, GW-DOC-SPECIFICATION-STANDARD, GW-DOC-LIFECYCLE-CONTEXT, GW-DOC-WORKBENCH-UX and GW-DOC-WORKBENCH-COMPONENT-ARCHITECTURE. Inspect GW-DOC-CANONICAL-CONTRACTS for singular admission/continuation law and change only affected semantic clauses; retain data/schema shapes except the explicitly justified changes in D05 and any separately admitted minimum necessary delta. For F06 reconcile the current GW-DOC-INSTALLATION-READINESS model/Settings and bootstrap clauses, GW-DOC-OPENCODE-INTEGRATION §§4–5, GW-DOC-CANONICAL-CONTRACTS configured-model and evidence clauses and GW-DOC-TECHNICAL-ARCHITECTURE §34.8/provider admission, plus actual contrary consumers. Preserve account-selection independence and historical version pins under existing canonical law; no blanket version bump or migration.

## Existing capability/reuse, behavior to replace, and necessary new concepts

Reuse ExecutionTask, SignedTaskBlock, dependsOn, executionTaskIsEligible, aggregateTaskCompletion, independent Run/Event identity, existing activeProviders map and exact task continuation, SQLite plural task query, Git fresh checkout/replay, pinned provider session, V0–V7, candidate member set/Acceptance and existing Workbench master/detail. Replace singular running-task lookup, global count==0 checks, tickActive held for task lifetime, unnecessarily full prompt projection and single-task observation/command assumptions. F05 introduces only the bounded instruction configuration and exact method/turn evidence semantics in D05; no new task/lifecycle model. F06 extends that same configuration with one optional per-assignment model reference inheriting the centralized configured default, retained in the existing method-binding evidence and bound at the existing provider-admission boundary; it introduces no new assignment, task or control-plane model.

## Technical requirements/architecture

### D01 — Existing coordinator, plural task progression

Reuse existing task/Approval/Run, SQLite, checkout/replay and provider owners (E01–E07, E13–E17). D01.1 owns admission and supervision; D01.2 owns plan independence; D03.1 owns lifecycle and finalization; D04.2 owns feasibility. Reuse per-Run OpenCode process/session, private HOME/config, ephemeral port/password, permission binding and cleanup. Preserve required shared Settings/account/gate exclusion across task lifetimes; no provider pin, credential store or integration replacement absent proven necessity. No priority classes, quotas or distributed machinery.

#### D01.1 — Bounded admission and tick contract (candidate decision)

Use a fixed initial limit of **four admitted post-signoff ExecutionTasks** (including linked QA correction), sufficient for two plans with two independent tasks each. No Settings field, per-project limit, quota or scheduler policy API. This is a candidate design decision, not a measured provider capacity; the post-UAT feasibility gate must confirm four productive effects can safely operate or return to DESIGN. Count distinct current RUNNING task IDs plus stopped/invalidated task drives whose effects have not settled; never count each successive Run as a fresh task slot. Existing pre-signoff stage execution semantics are unchanged. A single transient task-ID-keyed set/map of drive promises, analogous to existing stageTurnTasks, is justified for duplicate-drive prevention, drain and capacity fencing; no new persisted facts. Hold a slot until the task is terminal/blocked and its owned effects settle, not merely until a provider exits.

Use existing approval order with existing signed task order. Each refill pass first admits at most one eligible task per WorkItem (prefer WorkItems with no admitted task, preserving order), then fills spare slots by repeated traversal. Skip unavailable roots, stale/ineligible/conflicting candidates and local admission failures with existing governed diagnostic/return behavior; no failure in one WorkItem aborts unrelated admissions. No artificial serial dependency or new priority algorithm. Use existing dependency eligibility; actual overlapping scope/semantic effect incompatibility must be prevented by approved plan decomposition and existing scope enforcement. Distinct WorkItems against one repository use separate immutable baseline checkouts/candidate sets, never concurrent writes to the operator checkout. No cross-approval merge. Cross-Approval same-repository admission protects actual shared effects (operator checkout, state/account/gates) and exact freshness at existing owners; it does not compare changeSurface globally or create a semantic conflict detector. Each Approval produces only its own independently verified candidate set; overlapping candidate paths alone are not a reason to serialize isolated work. If delivery/current repository authority changes, existing freshness/reconciliation law governs the affected Approval, not a new cross-Approval merge or compatibility promise. Neither independent success nor parallel proof authorizes combined integration or publishing.

Under the short tickActive decision exclusion, recheck current runtime, exact ready repository, account/settings guard, current WorkItem/Approval/task and dependency/slot admission transaction immediately before creating each Run. Register one owned drive before releasing exclusion. Never await a complete provider turn or task in tick. Recover existing RUNNING tasks without owned drives only at actual startup or explicitly reconciled operational loss; no periodic recreation of live drives. A drive catches unexpected failure, records the existing applicable operational/precondition outcome against its still-current identity and uses existing bounded recovery or block; in finally settle its effect ownership and request refill via the same readiness-aware callback. Coalesce wakeups during an active pass; drain pending wake once the lock releases. Wake after sign-off, exact ordinary Resume, QA SUBMIT, task slot release and readiness restoration, plus existing periodic safety tick. No new timer loop. Stop prevents new dispatch/continuation; cancel or drain tracked effects before replacing runtime or closing SQLite.

Retain existing POST /api/tick, TickResult and CLI output shape. STARTED means the pass actually dispatched at least one exact Run, with the first such task/Run pair in deterministic admission order; it is **admission/dispatch acknowledgment, not completion or full batch count**. NO_WORK/null/null means no new Run dispatched in that pass (including saturated capacity); existing task/Run reads provide progress. A recovered continuation is reported only once its actual Run is created/admitted. Preserve TICK_ALREADY_ACTIVE 409 for a competing decision pass, not for an active independent task. Manual task Start continues to return 201 and exact created Run, never waits for task completion or silently starts another task. Capacity exhaustion/stale/duplicate identity uses existing conflict boundary, with no mutation. Existing ordinary Resume may return a task to TODO without consuming a slot; linked QA Resume which restores RUNNING must pass capacity admission before its existing exact transition. A failure during async preflight cannot leave a phantom reservation or RUNNING row without recoverable lineage.

#### D01.2 — PLAN and R3 independence enforcement

Amend P2/P3 canonical serial-only provisions and S8/S11 plus existing lifecycle context/PLAN/R3 authoring instructions and conformance questions. Use the existing `order-tasks` block unchanged. Each proposed task must be explainable in current PLAN prose keyed by its planTaskId: (a) independently executable on Approval.baselineCommit; (b) task-local requirement/design/acceptance refs and concern scope; (c) necessary ordering-only dependsOn and rationale; (d) physical forecast and semantic owner/effect boundaries; (e) independent required validation and safe overlap with other tasks. Group changes requiring another task's code or joint proof in one task with ordered internal steps. Do not require a minimum task count for work that is inherently coupled.

Keep mandatory deterministic parsing/admission/concern/gate/ref/scope checks in existing core/execution and authority.validateTaskDefinitions; keep mandatory PLAN/R3 semantic conformance questions and independent verdict in stage.ts and canonical lifecycle authority. Only professional approach prose is editable through F05. Removing the planning or QC skill or changing an editable step prompt cannot remove these generated questions, structural checks, stage limits or the independent R3 verdict. R3 independently reviews the exact PLAN bytes and current canonical task block, checks each pair proposed for concurrent execution for shared mutation/contract/effect or verification coupling, checks each dependency has an actual prerequisite and no material byte-transfer assumption, and checks repeated context/verification versus cohesive ownership. Reject unsafe or artificially fragmented plans, unused ordering edges, insufficient scope/authority, and any task that needs unimplemented capability. Retain existing parser/cycle/concern/gate/authority checks and existing semantic conformance/admission path in stage.ts and authority.ts. Do not infer semantic independence solely from nonoverlapping glob strings, add a graph schema, or force an AI to emit a new machine-readable ledger. A semantic failure returns PLAN; unresolved architectural ownership returns DESIGN. R3 does not repair either. Prove positive independent decomposition, legitimate coupled single task, and negative unnecessary dependency, shared semantic owner and candidate-byte reliance via existing PLAN/R3 conformance paths.

### D02 — Existing context resolver and renderer

Reuse `approvalContext`, `approvalContextForRun`, signed ref resolution and `renderArtifacts` (E08/E18). D02.1 owns identity and full protection; D02.1a owns selection.

#### D02.1 — Exact selection, origin and identity (candidate decision)

At execution context admission use the existing verifyApprovalClosureBytes and immutable baseline manifest (same signed manifest resolution as signedCriterionResolver). Full closure verification, currentMaterialFresh, packageHash, V0/V1, existing full protected path set and permissions stay unchanged. Resolve prompt selection from signed bytes and retained members only, not from newly reachable current files or regenerated current catalog ranges. Use existing source-aware origin/ref closure functions; fail closed if any required selection is absent/ambiguous or hash-invalid.

D02.1a is the sole selection algorithm. Whole verified members and retained Order ranges are the carriers, not inferred heading slices or summaries. D01.2 owns task-specific authority declarations.

Ordinary Builder/Reviewer/Remediator share the selected authoritative artifact set with their existing role-specific instruction and exact candidate/reviewer/failure input; QA retains immutable submission/event/trigger lineage and member proof. Use the existing contextHash fields (stage, role, WorkItem/source, task, selected projection, projectAuthorityForSources and QA fields) under D02.1a's versioned semantics. Hash and render the same material on admission/reconstruction; compare Run.contextHash before invocation. Missing or changed identity fails closed. Provider assertAgentInstructionsResolved and protectedPaths consume the complete signed P1/Approval closure independently of payload selection.

##### D02.1a — Closed signed selector and retained semantic identity (G04)

Use the verified `approvalClosure` and unique PROJECT_MANIFEST member via the same immutable baseline read/parse as `signedCriterionResolver` (authority.ts:247–275). A pure selector consumes only the verified signed set and exact immutable manifest/WorkItem schema/task. Do not call `resolveCurrentStageAuthority`, current catalog selection or current-tree expansion to choose payload members. Keep freshness checking separate. The exact inclusion algorithm for new semantics is:

1. Retain signed PLAN plus all signed R1/R2/DESIGN lifecycle outputs, source and PROJECT_MANIFEST members and any non-governance members from the current execution material set (except R3 remains the approval root, not injected merely for membership). Whole lifecycle artifacts are retained, not heading guesses. Retain every signed P1 governance member, including AGENTS.md and inherited/override/extension authorities; this is the conservative common set.
2. Read each retained R1/R2/DESIGN/PLAN and signed R3 bytes using existing artifact custody. Reuse the declaration logic of `stageArtifactAuthorityRefs` (authority.ts:593–619), refactored to take verified bytes rather than current-tree read; `stageTemplateAuthorityRefs`, `stageDocumentAuthorityRefs` and `authorityDispositionOwnerRefs` retain schema-specific law. For PLAN only omit the appended flatMap of every task's acceptanceRefs/authorityRefs; keep actual document declarations. For v1, where body-reference detection cannot safely distinguish sibling material, retain all detected explicit refs. Include declared manifest stageAuthorityRefs for all admitted stages R1–R3 (v2), and explicit project-only dispositions, overrides/extensions. Resolve mandatory Order refs from the retained versioned runtime/template/default selections of the signed package, including signed execution and candidate/validation refs; do not substitute the current `mandatoryOrderRuntimeRefs` catalog versions for retained selections. Preserve both origins for same-spelled mandatory and explicit refs.
3. Add exactly selected task authorityRefs/acceptanceRefs and applicable concern authority sources. Match manifest concern authority patterns against verified signed project governance paths using existing repositoryPatternMatches and signed manifest layer law; require every applicable pattern expansion from immutable baseline to be represented in the verified package (reuse repository committed-file/tree and project resolution owners, never current files). Add any explicit gate materialRefs for the task's signed gateIds through existing signed ref resolution. For a concern or gate dependency that cannot be distinguished safely, retain its whole signed member; missing required membership fails closed. No path/name guessing.
4. Resolve common + task seeds via existing `resolveSourceAwareAuthorityRefs` and `resolveAuthorityRefClosure` with signed manifest.refDependencies, exact admitted Order ref IDs from signed members, inherited defaults/overrides as already admitted. Map explicit refs through `signedAuthorityMember` / `selectSignedAuthorityMember`; mandatory Order-origin selection by exact retained orderSource.ref; validate project-only origin and unique membership. Reuse `projectAuthorityForSources` with project authority reconstructed from signed manifest and admitted signed paths, not current resolved reachable authority. Retain applicable refDependencies transitively. If a retained signed governance member cannot be proven unrelated because legacy/common selection is ambiguous, keep it. Exclude only governance members attributable exclusively to other tasks/concerns/gates after these sets; deterministic deduplicate in existing ordering, use renderArtifacts with retained exact ranges. Keep the complete signed closure for protection/V0/V1.
5. Introduce the next versioned lifecycle-context semantic pin through the existing Order authority catalog/retained owner version mechanism; new approved packages carry the new mandatory runtime ref, older packages with prior retained lifecycle-context owner versions use their original context-selection/hash interpretation. Identify the exact new version by signed Order origin/member ownerVersion, not mutable installed version or path. Reject ambiguous version mixture as existing package precondition. For new selection hash immutable task fields for ordinary and QA with the exact same selected material/projection at admission and reconstruction; existing legacy ordinary hash may use original task state, so preserve original reconstruction path and never rewrite stored hashes. Current freshness/return law remains authoritative: if a legacy package becomes stale it returns normally, not silently re-signed. The integrated PLAN T04.1/T04.5 implements SD07's exact retained V3/current V4 selection; no new context field/store or overwrite of a retained pin.

#### D02.2 — Matched efficiency proof

Use representative independent work with distinct authority in two WorkItems (two tasks each). Hold baseline, requirements, signed scopes/gates, pinned model/settings and environment constant for matched comparisons using the existing case-local harness and integrated PLAN/SD08 test-only controls: (a) broad versus selected authority with identical methods and serial admission; (b) applicable-plus-unrelated methods versus selected methods with identical authority and serial admission (test-only comparator); (c) serial one-slot versus parallel four-slot with identical selected authority/methods. Measure sign-off/admission readiness through final verification/Acceptance readiness including all roles, retries, gates and waiting. Record exact Run/evidence identity, actual overlapping productive turns, elapsed wall time, total injected bytes, task/role counts and provider input/output usage where exposed. Repeat matched timing at least three times; if prevented by a documented environment restriction, do not claim median improvement until sufficient runs. Require actual overlap on both dimensions, lower median elapsed time and strictly less irrelevant input for the task-distinct case, with equivalent correct scoped outcomes and all required proof. Establish admissible usage measurement before final certification or explicitly record unavailability; do not infer actual token/billing savings from bytes. Fixtures prove mechanics, not live model quality, billing or speed. No telemetry product.

### D03 — Existing per-task proof and aggregate lifecycle

Reuse workspace/replay, candidate capture, V0–V7, terminal states, bounded recovery and member evidence. D03.1 owns transition/currentness law; existing shell gate cancellation or exact effect drainage must settle before releasing a task slot (E17).

#### D03.1 — Exact lifecycle transition integration

Reuse `transitionWorkItem` and existing task/Run state owners. No new WorkStage, WorkItem status, task status, event vocabulary or persisted aggregate. Derive aggregate execution policy once in existing pure core ownership from current Approval task facts; enforce it atomically at existing state mutation boundaries. Resolve exact signatures and versioned clauses at the affected integrated implementation boundary. The following is the necessary transition closure, not a separate executable state machine.

| Current boundary / event | Required state/effect and scope | Existing producer / proof owner |
|---|---|---|
| IDEA → R1 → R2 → DESIGN → PLAN → R3 → AWAITING_SIGNOFF (including admitted early R1 terminal) | Unchanged single stage owner, proposal/adoption, human input, conformance, source/authority return and exact sign-off rules. Different WorkItems may progress independently; no new intra-WorkItem pre-signoff parallelism. | lifecycle.ts, stage.ts, authority.ts; existing stage and conformance tests. |
| SIGN_OFF | Same transaction creates one Approval, all signed TODO tasks, EXECUTION/ACTIVE. Wake existing readiness-aware scheduler only after commit; no unsigned or partial execution. | authority.ts/signOffWorkItemUnlocked; daemon sign-off tests. |
| Ordinary exact task start | Current EXECUTION/ACTIVE, TODO, satisfied dependsOn, exact target readiness, capacity and compatible independent work. Atomic RUNNING + Builder Run, one drive per task. Unrelated active work is not exclusion. Revalidate within admission; blocked task never starts implicitly. | execution.ts/startExactExecutionTask/startEligibleTask, coordinator.ts, SQLite; admission/duplicate tests. |
| Role transition / checkpoint / bounded retry | Task stays RUNNING across completed predecessor Run → exact REVIEWER/REMEDIATOR or permitted replacement Run, even when no provider is active. Preserve one active Run per task and existing trigger/budget; no new task or reset. Task-local checkpoint evidence; stop/fence effects on invalidation. | execution.ts/continuationForRunningTask, core/execution.ts/decideOperationalRecovery, validation.ts. |
| Local failure / cancellation / exhausted retry | Only exact task and Run become blocked/terminal as existing classification requires; independent eligible or RUNNING siblings continue. WorkItem stays ACTIVE if independent work can progress; becomes BLOCKED only when no such work remains because of blocked tasks. Capacity waiting alone is not BLOCKED. Recompute on every terminal task transition; repeated block is coherent, not second generic BLOCK_CURRENT_OWNER. A dependent waiting on blocked prerequisite is not falsely eligible. | execution.ts/setWorkItemExecutionBlocked, failure and finalization callers; coordinator.ts/cancelRun; pure aggregate/lifecycle policy. |
| Exact execution Resume | Apply GW-DOC-CANONICAL-CONTRACTS §§17/18/21 exact task-local admission and successor/recovery law (including entitled continuation failures); integrate aggregate recomputation and preserve independent siblings, budgets and pre-signoff Resume. | coordinator.ts/resumeWorkItemUnlocked, core/execution.ts/executionResumeIsAllowed, server.ts/http.ts and Workbench. |
| Task success / all-no-op / mixed change | Atomically finalize exact Run and task; recompute all current tasks. If some tasks outstanding, remain EXECUTION with derived status. All successful and all no-op → COMPLETE/ALREADY_SATISFIED; any candidate-producing member → AWAITING_ACCEPTANCE/ACTIVE with exactly one existing OPENED or REVIEW_COMPLETED. No early completion, no duplicate round, no fabricated combined tree. | execution.ts/completeExecutionAggregate, publishCandidate and final proof; core/execution.ts/aggregateTaskCompletion; candidate review folds. |
| Actual stale approval / source change / SPEC_INVALID / upstream design failure | Existing classification determines exact earliest owner; invalidate affected approval, stop new admissions/continuations, fence all its active/late effects, preserve historical evidence and other approvals. Do not let a second stale Run overwrite already-returned stage or current Approval. Re-entry and new sign-off use normal stage law; old task effects cannot mutate new authority. Preserve separate explicit Acceptance source/authority recovery. | execution.ts/blockOldApprovalAndReturn/reviewFailureReaction; work-item-source.ts/reconcileWorkItemSources; authority.ts/reconcileWorkItemAuthority; existing source/authority owner policy. |
| Startup / shutdown / runtime replacement | Reconcile exact interrupted candidate or recorded operational loss per task; do not recover live work on scheduler resume. Prevent old drive effects after shutdown, preserve task claim through between-role gaps, release capacity only when effects stopped/drained. Multiple interrupted tasks use independent recovery budgets. | coordinator.ts/recoverInterruptedRuns/stopCoordinatorScheduler; execution.ts/reconcileInterruptedCandidate; Settings/account guards. |
| AWAITING_ACCEPTANCE / queued QA | Existing exact current member/submission/sequence/hash checks, one review at a time per Approval; queued correction atomically reopens exact candidate task as REVIEWER and enters EXECUTION/ACTIVE. Shares bounded scheduler with unrelated WorkItems. Retain existing finding/disposition/retest and no-op challenge/return. | coordinator.ts/Acceptance commands, execution.ts/startEligibleTask; existing candidate review owner. |
| Acceptance / COMPLETE / history | Existing explicit human ACCEPT with exact proof and no unresolved findings; no-op terminal semantics unchanged. COMPLETE and historical Approval/Run are observational, not execution authority. No new stage or publishing effect. | authority.ts/Approval observation, coordinator.ts/Acceptance, core/lifecycle.ts. |

Every producer that writes a WorkItem lifecycle tuple, task state, Run control outcome or controlling proof must be mapped to the existing owning transition and exact current identity, including delayed provider startup, gate result, validation event, candidate capture/recovery, cancel, source refresh and final review. Recheck same WorkItem/Approval/task/Run and appropriate state atomically before any controlling mutation; do not add a second status owner. Use existing WorkItem mutation guard for short conflicting mutation/adoption boundaries, not the agent lifetime. A source/authority failure or an unexpected execution-drive error in one WorkItem cannot strand or globally serialize unrelated admitted work. If genuinely missing fact/transition is demonstrated, resolve smallest change at canonical owner; no new workflow framework.

### D04 — Existing Workbench and command boundary

Reuse queue, task master/detail, browser-safe lifecycle/validation projections, rail, Context/Evidence, current/historical selection and HTTP (E09/E11/E19/E28). D04.1 owns F04 interactions and command changes; D05.5 separately owns F05 Settings and invocation inspection. Preserve navigation/header, PLAN Markdown, Approval and Acceptance; correct affected singular consumers only.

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

Keep Start, Run Cancel and Resume endpoints; consume the exact canonical command/admission and response contracts in GW-DOC-CANONICAL-CONTRACTS §18 and SD07. Browser http.ts binds the selected current task/Approval/controlling Run and uses the unchanged pre-signoff branch. Capture IDs at click; pending/error state applies to that action, not another selected task. Retain existing useQuery keys tasks(workItemId), runs(workItemId), runEvents(runId), currentApproval(workItemId), and exact historical approval keys. Use existing invalidation owner and polling for execution observations (including task RUNNING with no active Run, queue waiting and blocked/active transitions); ignore superseded query/action results for a different task/Run. No new browser workflow state or global mutations disabled solely by another task's active Run.

Retain project navigation and aggregate lifecycle label (not itself proof of running agents). For rendered visible current EXECUTION rows, use one existing tasks/current-Approval observation per WorkItem for active/blocked counts/status and honest pending/unavailable states. If tasks GET is not current-only, filter by exact current Approval, never ordering. Share query keys/cache and existing refresh cadence with detail; stop on unmount/project switch/hidden/non-EXECUTION. No new timer, queue DTO/endpoint or per-row Run/event/authority fetch. Browser/network proof: N rendered execution rows need at most N task and N current-Approval reads per existing refresh interval excluding explicit invalidation; zero hidden/non-execution or per-row Run/event reads and no duplicate key requests per refresh. Revalidate against current source. Use existing component grammar and browser/atlas captures for desktop/narrow, Light/Dark/System, keyboard/focus, mixed activity/blockers, selected/historical/stale/pending states. Resolve pinned component APIs and actual consumer feasibility from source before admission; executable rendered proof follows integrated PLAN §5/P04/P09.

#### D04.2 — Pinned-provider and gate feasibility proof (G05)

Resolve pinned provider topology, native capability, existing shared store, effect owners and gate isolation from current source evidence. Actual feasibility requires the integrated PLAN's case-local proof: execute a focused pinned OpenCode v2.2.6 (or exact current supported pin) probe on the frozen integrated candidate using existing productive admission and Drive fixtures. Four simultaneous isolated workspaces/processes share existing persistent OpenCode state with unique actual ports/session/registry/controller correlation, distinct native read/edit/tool inputs and evidence, exact signed instruction/permission/credential binding. Use a controlled overlap barrier, cancel one during active work and one during delayed admission, prove exact process/session/config cleanup, other tasks complete with no cross-session results, workspace leakage, store locking/corruption or credential mutation. Prove concurrent required gate invocation with isolated workspace/environment and test state/scratch roots, or narrowly serialize the exact unsafe shared effect. Use scratch/controlled test account; no live credential changes. Author required harness correlation in the existing owner during source implementation; execute exact case-local proof under integrated PLAN §§4–5, including incremental verification. Record exact binaries, commands, state identities, overlap, terminal results and negative proof against the frozen candidate. If unsafe, return to DESIGN with actual mechanism and smallest necessary correction; no automatic database split/provider replacement or wider scope. Source admission is not proof of feasibility.

### D05 — Governed workflow prompts and discipline skills (minimum candidate design)

F05 adds exactly two independent configuration responsibilities to existing Order, and read-only invocation evidence. It does not add an agent runtime or change work semantics. Research E30–E35, external skill screening and the F05 closure audit support this candidate design. Preserve mandatory P1–P7 authority, stage/role boundaries, output schemas, provider permissions, event admission, gate/QA/Acceptance and D02 full signed-closure law. Editable text is methodology, not a substitute for any of those constraints.

#### D05.1 — Ownership and one-way references

- **Skills:** one stable application-owned skill ID, display name and exact nonempty Markdown method per independently managed discipline resource. No workflow/category, assignment, reverse relation or executable scripts/tool declarations in the skill. IDs and shipped inventory are fixed for initial scope; editable text only. Do not build creation/deletion/import, a marketplace, nested skill dependencies, version-management UI or native skill installer.
- **Step prompts:** one stable prompt ID, display name and exact nonempty Markdown instruction body describing how to interpret the workflow inputs and perform the decision responsibility. Shared stage/role defaults can reference the same prompt ID. Editing a shared resource explicitly shows its affected category/steps; do not clone identical prose, add implicit override chains or introduce a separate custom-prompt creation feature.
- **Workflow assignments:** unique existing kind/stage/role/QA key, with schema-admitted steps and independent prompt and skill references per key. Required references are unconditional; conditional selectors are exact (skillId, projectId, concernId) with OR across matching rows, using existing canonical branded ProjectId/ConcernId and manifest membership. D05.2 owns selection and D05.2a owns selector lifecycle; D05.3a owns structural validation. No new runtime classification or role (including QA/document work), regex/DSL, inferred mapping, task field or reverse assignment.
- Skills and step prompts are separate resource definitions in one small application instruction configuration; workflow assignment references identities only. Physical storage in one atomic document does not transfer semantic ownership. Pure resolution consumes immutable typed data and exact existing context facts; effectful reads/writes/rendering stay at existing shell/daemon boundaries. No DTO layer or shadow lifecycle/authority model.

#### D05.2 — Initial default coverage and selection

D05.7 is the sole exact initial inventory, instruction text and assignment payload. Stage/role prompts define responsibility and interpretation of supplied inputs; skills own methodology. R1 variants are kind-specific; later CHANGE/DEFECT prompts may share a resource, with independent category assignments. No prompt for unavailable stages, human sign-off/Acceptance, deterministic gates, cancellation or other non-LLM operations. Qualify original authored content under D05.6; no generic persona-only text or unrelated prescribed architecture.

Specialist methods require explicit required or conditional assignment; D05.7 owns the initial exact Order concern pairs. At admission resolve required refs in declared order, then matching conditional refs sorted by skill ID, deduplicating first occurrence (required wins). Use exact WorkItem or signed task concern membership; include no unrelated or recursive methods. D05.2a owns applicability and stale selector lifecycle; D05.3a owns structural validation on every load/save and admission. PLAN/R3 flag materially required but unconfigured methodology through existing semantic review, without assuming a global concern taxonomy.

##### D05.2a — Conditional selector lifecycle (G08)

At Save, new/changed conditional rows must select a currently configured READY project and exact manifest concern; an existing unchanged row may be retained if the project is disconnected/unavailable or the concern removed/renamed. Show it inactive/unavailable with exact stored identity; operator may remove or reselect. Do not silently rewrite or globally invalidate unrelated work. Match only the current WorkItem project/concern set (signed manifest/task for execution); target readiness follows existing law, and retained bindings never re-resolve against current config. Reconnect with the same exact pair permits a new chain to match. Changed authority follows existing freshness. Use existing project/manifest inspection for choices; minimally expose exact concern identities there only if absent, without a new catalog or DTO. General defaults remain usable without conditional rows. D05.3a owns malformed resource/duplicate/reference rejection.

#### D05.3 — Configuration, editing, activation and custody

Use the tracked default resource in D05.7 and one optional saved complete document `agent-instructions.json` under stateRoot, distinct from OrderConfig v4. Existing package/archive includes the shipped resource. If saved content is absent, validate and use shipped bytes without auto-write; otherwise validate the saved complete document, never layer or merge it with defaults. Upgrade preserves valid saved edits; incompatible/corrupt content blocks new admissions through the existing Settings error boundary without invalidating valid bound chains. Future incompatible resource formats require an actual owner decision. Existing shell config/state-root owner performs atomic temp-write/rename/fsync with private non-symlink protections; existing Settings daemon uses a short document mutation exclusion, not beginSettingsMutation's active-Run/runtime-replacement path. Concurrent admission observes one complete old or new snapshot. D05.3a owns the exact configuration contract, command and editor behavior. Existing authentication/browser mutation-origin law applies. No arbitrary paths, historical edits, server template evaluation, SQLite table or second persistence system.

An **independent new STAGE admission** binds its one resolved step prompt, applicable skill bytes and effective model (D06) at existing stage admission. Interactive reply and format repair retain that binding; a linked Continue/Retry under P6 §18 retains the predecessor's proven method bytes, configuration hash and effective model even when it creates a new Run/root with fresh material. SD06/07 owns the exact linked lineage and historical model-origin realization. A **new signed task's first admitted Run** binds the resolved method resources and effective models (D06) for all applicable existing Builder/Reviewer/Remediator and linked QA variants of that task, selected against immutable signed concern facts; only the current role's selected text is rendered at each turn. Keep those exact bytes/identities for the whole task causal chain, including retries, Resume, between-role gaps, later QA correction and restart. Never re-resolve retained v2 chain selections; D06 owns model-only compatibility for v1 roots. A new task with no admitted Run uses the then-current valid configuration. An unfinished stage attempt without provable method binding refuses linked admission; only an independent explicit Start may bind current configuration, without revising earlier verdicts or manufacturing historical method/model. Method revisions do not themselves change canonical authority/contextHash or signed package; existing material authority changes still trigger existing freshness/return/reapproval. Keep D02 context identity separate; add method binding digest to invocation provenance, not reinterpret retained legacy context hashes. Do not call method text canonical authority. Preserve old Runs with their actual recorded method binding or absence thereof; no fabricated historical prompt or automatic migration. Unbound legacy boundary: an exact legacy signed Approval is identified by retained pre-D02 new-version pins and absence of a governed method-binding event. A completed legacy candidate remains valid under existing authority/proof. The first new QA REVIEWER for an exact human SUBMIT against that legacy candidate binds current methods (all task role variants) under its new Run, explicitly records legacy predecessor/member event and submission, and leaves previous evidence unmodified; subsequent QA review/remediation uses that binding. An eligible legacy TODO task with no binding (including an ordinary explicit Resume) may bind at the new Builder admission, recording any prior legacy attempt. An unfinished unbound legacy RUNNING task recovered on upgrade must first take existing interruption/precondition block, never automatic rebinding; exact operator Resume uses existing freshness and budget checks, and ordinary TODO start binds as above. For linked QA Resume of that legacy task, admit the exact existing continuation Run with new binding in the Resume/admission transaction before driving it (same role/trigger, no budget reset). New-version governed task missing required binding is corruption, not legacy; old-version chain with any governed binding event must use it and fail on missing/corrupt evidence. No task/history migration or fabricated historical method. Existing eligible explicit QA SUBMIT or Resume is the authorization boundary, not a new command. Preserve historical legacy context interpretation even when a new method binding is attached.

Missing, ambiguous or corrupt governed bindings fail closed under existing precondition law. D05.3a owns atomic retained evidence and admission; no separate history database, Approval/task field or generic snapshot service. Confirm crash/recovery at the accepted source; extend the existing evidence event only if necessary.

##### D05.3a — Exact retained binding and editor contract (G10/G11)

Use closed canonical P6 schemas at core/contracts for the configuration and exact Order-written evidence; not DTO projections. Configuration v1 exact fields are D05.7 (skill/prompt {id,name,markdown}, assignment {kind,stage,role,qa,promptId,required,conditional}; conditional {skillId,projectId,concernId}), with the optional closed modelSelection field defined in D06; names/IDs/key coverage are fixed, markdown valid nonblank UTF-8/no NUL, strict unknown-field rejection, exact unique required IDs/conditional triples. Canonical GET state is {configuration,sha256} over exact effective file bytes; PUT is {configuration,expectedSha256} → same state or existing 409 stale current state; server computes readback SHA. Use one current-resource owner and one Save transaction, no runtime replacement: parse the proposed document, atomically check competing Settings/account mutation and admission decision guards and acquire the existing short Settings mutation exclusion before reading the current effective document and account/runtime identity, compare expectedSha256, validate fixed inventory/references, D05.2a and D06 changed selections under that captured context, recheck current runtime/account and expected hash at commit, then atomically write and release in finally. Reject stale context through the existing conflict/recovery boundary without writing. All new stage/task/legacy admissions and runtime/account mutations respect the same exclusion at their existing commit boundaries; a racing admission binds one complete old or new assignment/default snapshot. Do not drain already admitted chains or hold the guard over their provider turns. Preserve existing failure/cleanup and wake behavior. Serialize document using existing canonicalJson or exact deterministic JSON writer (shipped source D05.7 is byte-exact; saved state identity hashes actual stored bytes). Existing MarkdownEditor receives selected text plus **loaded whole configuration SHA** (not just text hash) as sha256 and captured resource key; onSave(expectedSha256, markdown) changes only that selected resource in the exact loaded configuration snapshot, submits full proposed config with captured hash, maps UPDATED/STALE to existing ExpectedHashWriteResult with exact selected text and new/current config hash. Never splice onto silently refreshed data or merge a stale buffer. Assignment edits use same captured full snapshot/hash and one atomic save; prompt+assignment edit in Workflows uses one dirty owner and one save (MarkdownEditor toolbarAccessory/owning composition where needed), cancel restores loaded snapshot, switching resource/category/destination uses existing dirty-navigation confirmation. Shared prompt edit affects all referencing keys visibly; assignment edit affects only selected key. On 409 preserve attempted buffer and show conflict/current source; reload/discard explicitly before retry, no automatic overwrite. No second editor or independent per-resource revision store.

First new Run admission writes a model-aware v2 root (D06) to `instructions/binding.json` under exact Run evidence before linking it using existing Order-only PROVIDER_DIAGNOSTICS_RECORDED within the same SQLite transaction as Run creation/controlling state. Retained v1 root shape (read-only compatibility; D06 owns v2): {version:1,workItemId,approvalId:null|ApprovalId,executionTaskId:null|ExecutionTaskId,runId,baselineCommit,configurationSha256,origin:"NEW_STAGE"|"NEW_TASK"|"LEGACY_FIRST_ADMISSION",legacyPredecessorRunId:null|RunId,legacyTriggerEventId:null|RunEventId,methods:[{kind,stage,role,qa,prompt:{id,sha256,markdown},skills:[{id,sha256,markdown,selection:"REQUIRED"|"CONDITIONAL",matches:[{projectId,concernId}]}]}]}. Exact source text SHA is sha256Text(markdown); binding evidence SHA from writeRunEvidence. Stage binds one method; task binds five ordinary/linked role variants selected for signed facts (Builder, Reviewer, Remediator, QA Reviewer, QA Remediator). Deduplicate same skill by ID; required wins reason, matches sorted exact; no whole unrelated catalog retained. Origin/legacy fields consistent with exact existing history, require non-null predecessor for legacy prior work, exact trigger where present. Existing Run.contextHash remains authority identity; the referenced evidence SHA identifies the retained admission binding (method-only for v1, including model for v2). Method text identities remain independent. A subsequent Run writes `instructions/binding-reference.json` using D06's version rule; the common v1 shape is {version:1,runId,workItemId,approvalId,executionTaskId,rootRunId,binding:EvidenceRef,kind,stage,role,qa}; validate reference to unique root evidence event and exact WorkItem/Approval/task/baseline/method key via readEvidenceRef; never read path supplied by agent or fallback to current defaults. Root Run itself uses its exact method key. For stage human reply retain same root. Use same transaction for new Run + linked evidence event; if filesystem write succeeds but transaction rolls back, orphan bytes are unreferenced and never used; if evidence write/link fails, roll back admission before effect. Existing same-Run event read restriction remains; UI opens root evidence using its exact root Run ID or current Run's reference, not a widened arbitrary file read. If a failure occurs after admission and before dispatch, existing interruption/precondition recovery validates retained evidence before any new turn. No new SQLite schema/table. For legacy QA/Resume use D05.3 exact admission and reference chain rules; no silent historical repair. Existing provider-emittable event allowlist must continue excluding Order-generated diagnostic events.

#### D05.4 — Existing LLM invocation integration

Retain stage.ts stagePrompt and execution.ts executionPrompt as respective assembly owners, run.ts renderArtifacts for canonical context, existing providerOutputContract, scope/permission and RunEvent validation. Keep stageDecisionText's mandatory authority bounds and stageConformanceQuestions' mandatory review predicates code-owned; move only editable professional approach prose into D05.7. Preserve mandatory role and QA constraints, no-op/checkpoint and reviewer output semantics; delete only demonstrated duplicate non-governing method text. Add D01.2 mandatory conformance checks independently of edited prompts/skills. Mechanical decision bounds, exact output bindings, signed-task schema, mandatory conformance predicates, allowed outcomes, no-op/checkpoint and QA assessment contracts remain generated from existing canonical owners and not editable. Do not duplicate these constraints inside skills. On new invocation: (1) resolve exact existing context using D02; (2) resolve the exact retained method binding (legacy admission only under D05.3/D06), render step prompt and selected Markdown method text once as separately labelled non-authority instructions; (3) existing exact work/role/evidence payload and resolved canonical material; (4) shell appends existing machine output contract and sends through existing runOpenCodeTurn. No arbitrary template interpolation or prompt DSL, autonomous agent dispatch, new tools, scripts or network fetch. D05.7 contains independently authored Markdown methodology, not installed native tools or imported upstream skills. Existing Console Library and MCP permissions remain unchanged; expose actual observed native IDs separately if available, never label them as assigned/used managed methods or claim hidden provider system prompts. This is the narrow F05 interpretation; native skill registration/import is explicitly excluded from this release addendum unless separately requested and proved necessary.

Checkpoint turn, human reply, operational retry and format-repair use existing exact causal input and current role binding. For new session render selected method material once; same-session continuation retains existing method context and does not repeat method bytes unless existing context reconstruction requires full prompt (then render the same bound material, never new defaults). Preserve actual mandatory context and output rules; do not redesign stage conversation history/compaction. Checkpoint and format-only repair are mechanical, not separately editable steps. D05.4a owns actual outgoing request capture, transport reconciliation and historical evidence; never reconstruct actual submitted text after the fact.

##### D05.4a — Exact outgoing evidence and reconciliation (G10)

Extend the existing shell `runOpenCodeTurn` → `runPromptToText` → `promptWithReconciliation` call path with one typed awaited Order-owned capture callback, using existing onDiagnostics/onActivity integration style; no new provider API/harness. Capture at the final `session.prompt({sessionID,id,text})` boundary for productive and format repair separately, using existing openCodePromptId and formatRepairPromptId. Before first transport call persist exact UTF-8 text at `provider/<promptId>/request.txt` and strict `prepared.json` (v2 for new captures under D06; retained v1 base shape) {version:1,runId,triggeringRunEventId,providerSessionId,promptId,kind:"PRODUCTIVE"|"FORMAT_REPAIR",rootRunId,bindingSha256,request:EvidenceRef}; link both in Order-only diagnostic event and await successful custody before network. On acknowledged client.session.prompt success write `submitted.json` with {version:1,runId,promptId,status:"CONFIRMED",preparedSha256}; link event once. If both existing transport attempts throw, link `submission-unconfirmed.json` with same fields/status:"UNCONFIRMED"; never assert non-submission or fabricate confirmation. Retry uses exact same promptId/text and existing prepared evidence (verify SHA, no overwrite). If observed exact final context contains admitted user message ID and identical text, may append existing confirmation evidence if not already recorded; if only ID is observable, report acknowledgment separately, not exact provider text verification. After a crash, a prepared record without a terminal marker means submission is unconfirmed; do not resend on startup except existing exact transport reconciliation in the live invocation. No invented new provider query. On evidence write failure before send, existing invocation precondition failure prevents effect; after send, preserve prepared and classify actual uncertainty through existing failure/recovery, never advance candidate on missing required evidence. Currentness fence at existing Run owner before controlling mutation; late evidence may document actual historical attempt only and cannot resurrect task or authorize output. Existing provider diagnostics path `provider/<promptId>/diagnostic.json` remains unchanged and separate. Existing EvidenceRef retrieval verifies linked bytes. No copy to logs, no hidden provider system prompt claim; actual sent Order text and exact observed native IDs only. Use existing access protections, do not capture credentials/headers/environment; any redacted/unavailable text is explicitly labelled rather than claimed exact. Native capability IDs are observed from admitted server binding where available, distinct from managed Markdown. Historical unrecorded prompts remain unavailable.

#### D05.5 — Two Settings destinations and existing Run inspection

| Surface | Exact minimum interaction and state |
|---|---|
| Settings → Skills | Existing Settings navigation/layout; shipped skill list by name/discipline, select exact skill, existing Markdown editor Edit/Preview/Split as width allows, Save/Cancel, current content identity and saved/error/conflict. No assignment editing, reverse mapping, new-skill creation/deletion/import or arbitrary repository editing. |
| Settings → Workflows | Existing category list from schema catalog, admitted step/role list only, exact selected prompt editor and referenced skill list. Required/conditional add/remove reference from shipped catalog; conditional uses exact configured project and manifest concern selector (show unavailable/stale reference explicitly). Shared prompt edit indicates other referencing steps before save. Save/Cancel same expected-hash boundary; no lifecycle sequence, graph, permissions or runtime settings edit. |
| Existing selected Run Technical Context/Evidence | Show step/category/role, bound method identity and selected skill IDs/digests/reasons; distinguish managed text from observed native capabilities. Open exact binding and actual prepared/confirmed/unconfirmed submitted turn bytes by existing EvidenceViewer, read-only. Exact Run/turn selection and historical/unrecorded states; no edit in evidence; optional navigate to current default in Settings, not historical rewrite. |

Reuse SettingsWorkspace/SettingsSection, WorkbenchSettingsLayout, WorkbenchMasterDetail where geometry fits, MarkdownEditor/MarkdownSourceEditor, WorkItemContext, EvidenceViewer and existing query/dirty-navigation/keyboard/theme/responsive owners. D05.3a owns editor/save semantics. Confirm actual rendered state, route and selector bindings against accepted UAT components. Limit editing to application method resources; do not widen signed WorkItem Markdown authorization.

#### D05.6 — Qualification, boundaries and readiness

Use research shortlist as prior art only. D05.7 supplies exact independently authored initial texts and assignments for DESIGN source review/adoption before sign-off; no copying or third-party dependency. Actual qualification follows integrated PLAN §§4–5; no separate predecessor execution prerequisite. Existing verification owners test every category/step/role variant; actual productive prompt, deterministic reference selection, no duplicate injection, exact fresh/default/edit/conflict, current/retained binding across concurrent roles/retry/QA/restart, fail-closed corruption, exact submitted evidence and existing mechanical boundaries. Use existing productive certification and D02.2 matched comparisons for representative research, requirements, architecture, planning, engineering, backend, UX/UI, DevOps, documentation and QA/QC. Compare the enriched D05.7 methods with the prior shipped resource at `d9e192d559ccf2859e873d040fb1bd91444976c0` on matched representative cases through D02.2, holding authority, task, provider/model, available capabilities and environment constant; vary only the controlled effective method configuration. Judge against the same authority-derived criteria and independent review: correct outcomes, substantive defect detection, assertion/counterexample quality, evidence attribution, minimum change, forbidden effects, method bytes, elapsed time and actual usage where observable. Report regressions, inconclusive evidence and limitations rather than assume improvement. Qualify exact foundation/verification selection and unrelated-project omission; preserve operator-saved configurations and existing bound chains. Qualify every category/role/QA variant and negative applicability case. No new benchmark engine. Validate package resource inclusion, upgrade retention, typed configuration/auth and rendered two Settings views/selected Run. Original F01–F04 unchanged; F03 performance proof includes method bytes, not just authority material. No expanded requirements, runtime/provider model or generic infrastructure. Source adoption and exact accepted-source integration are admission prerequisites; actual method quality, pinned-runtime and rendered proof are final acceptance obligations. Material incompatibility or needed content change returns to DESIGN, with affected PLAN/R3 renewed before correction; no speculative additions.

#### D05.7 — Exact initial authored resource (G07)

The following JSON is the sole exact change-specific default-content payload, to be realized byte-for-byte (UTF-8, LF, final LF) as the shipped `resources/agent-instructions.json`; retain the existing byte-exact resource and verify it under integrated PLAN T07/P08. It contains 12 independently authored method skills, 13 shared or kind-specific prompt resources, and 22 independent category/step/role/QA assignments. No external skill text, code, scripts or unlicensed adaptation is included; the [R1 prior-art and source disposition record](research.md#default-content-selection-and-qualification) identifies the exact inspected Moka sources and their contributions to the independently authored methods. No external dependency is required. The exact text is a proposed DESIGN decision ready for review and qualification, not evidence of measured best-practice quality or admitted P3/P4/P6 authority. Changes required by final qualification must be adopted here and independently reviewed before corrective implementation, never invented by the worker. The existing canonical mandatory decision rules, conformance questions, task/event contract, permissions and output protocol remain separate and unchanged except for approved F01/F02 changes. IDs, names and assignment keys are fixed in v1; operator may edit Markdown and assignment references, including required/conditional selection; no new resource creation. The seed assignments use exact Order manifest pairs: existing UI/daemon/shell methods, foundation-specific delivery/document methods where relevant to the step, and verification-specific QC for research (unless already required). Core invariants and verification engineering/plan/review are covered by the required methods; no redundant specialist injection or inferred project taxonomy. Other projects retain general defaults and deliberate assignments.

```json
{
  "version": 1,
  "skills": [
    {
      "id": "research",
      "name": "Research",
      "markdown": "# Research\n\nRead the actual subject and governing sources. Identify the expected outcome, observed divergence and exact conditions; follow the causal path to its earliest responsible boundary. Compare alternative causes against discriminating evidence, including counterexamples and relevant baseline behavior. Rank unknowns by impact; request only missing material facts. Record revision-bound observations, inference, uncertainty and reproduction limitations separately. A report or current behavior is not authority; do not turn investigation into a fix.\n"
    },
    {
      "id": "requirements",
      "name": "Requirements engineering",
      "markdown": "# Requirements engineering\n\nDefine the initiating problem and minimum observable outcome. Compare the delta with governing requirements; identify exclusions and acceptance propositions in both directions. Challenge each material decision with boundary, negative, ambiguous and conflicting cases; resolve questions from sources first, then ask the responsible owner only for consequential unresolved choices, with alternatives and recommendation. Do not invent expected behavior from existing code or prescribe realization.\n"
    },
    {
      "id": "architecture",
      "name": "Solution architecture",
      "markdown": "# Solution architecture\n\nInspect actual owners, interfaces, state, dependencies, effects and proof. Compare no change, reuse, correction and minimum extension; justify any new responsibility. Derive invariants from requirements and map them to identity, atomic operations, asynchronous gaps, failure, compatibility and downstream consumers. Where state can interleave, repeat or arrive late, enumerate admissible sequences and challenge guards with counterexamples; distinguish a model assumption from a real constraint. Specify focused proof for each material invariant, including what the analysis cannot establish. Preserve required pure/effect boundaries; do not prescribe tools or patterns without justification.\n"
    },
    {
      "id": "planning",
      "name": "Implementation planning",
      "markdown": "# Implementation planning\n\nTranslate resolved design into minimum cohesive units with objective, scope/exclusions, owner, expected production/test changes, dependencies and completion evidence. Challenge each dependency against the actual starting baseline and semantic/effect overlap; keep genuinely coupled changes together. Allocate each invariant and negative path to an independently executable proof, with exact prerequisites, case-local state and an accountable owner. Separate authoring from execution under the admitted cadence; no unnecessary full-suite diagnosis. Trace outcomes to work or no-change disposition; return unresolved design upstream rather than duplicate authority.\n"
    },
    {
      "id": "engineering",
      "name": "Engineering",
      "markdown": "# Engineering\n\nInspect the assigned task, authority and baseline; establish whether change is necessary. Extend the existing owner minimally, preserving contracts, types, dependencies and unaffected behavior. For required tests derive expectations independently from the governing rule, select boundary and invalid inputs, and use round-trip, independent oracle, invariant or state-sequence checks where meaningful. Preserve reproducible counterexamples; design assertions that would fail if the relevant guard or decision were wrong. Use existing tools, exact case selection and admitted execution cadence; do not install tools, weaken tests or fix upstream ambiguity locally. Inspect the diff and report evidence and limitations.\n"
    },
    {
      "id": "backend",
      "name": "Backend engineering",
      "markdown": "# Backend engineering\n\nTrace canonical identity, invariants and ownership from input to output. Locate transaction boundaries and check/act gaps, including asynchronous calls; reason through competing admission, duplicate or reordered delivery, retry, cancellation, stale effects and crash recovery. Check validation, idempotence, resource lifetime, permissions and isolation at the owning effect. Identify a concrete counterexample sequence and focused proof for each material race or failure. Reuse existing mechanisms; distinguish modeled sequences from observed runtime evidence.\n"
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
      "markdown": "# DevOps\n\nIdentify exact environment, build inputs, pins, configuration and deployment boundary. Where relevant trace untrusted input, access to confidential data and possible external outputs through actual tools, connectors, mounted state and automatic delivery; prefer removing unnecessary access or egress to prompt-only mitigation. Check isolation, secret handling, startup/shutdown, health, rollback and recovery with reproducible admitted procedures. Scope prerequisites and reports to the actual invocation. Do not infer authority to probe external systems, install tools, publish, deploy or modify credentials.\n"
    },
    {
      "id": "documentation",
      "name": "Technical documentation",
      "markdown": "# Technical documentation\n\nWhere the assigned decision or change concerns documentation, inspect exact governing text and dependent references. Locate each proposition's single owner; when authorized to edit, revise that owner, retain only local consequences elsewhere, remove superseded meaning and preserve terminology, scope, versioned identities and history. Distinguish requirements from evidence and unknowns. For procedures specify the decision, inputs, action, observable completion and failure boundary; keep mechanical checks at existing executable owners rather than repeat them as prose. Check downstream readers and references; omit instructions that add no decision value.\n"
    },
    {
      "id": "qa",
      "name": "Quality assurance",
      "markdown": "# Quality assurance\n\nTrace each acceptance outcome to its governing criterion and exact admitted candidate. Challenge normal behavior with relevant boundaries, invalid inputs, stale state, reordered actions and recovery; retain a minimal reproducible example and actual versus expected evidence when available. Classify each finding as verified, non-reproduced, upstream or unresolved under existing dispositions; distinguish reasoned risk from executed proof and name missing decisions. Do not infer acceptance from green checks or make human dispositions.\n"
    },
    {
      "id": "qc",
      "name": "Quality control",
      "markdown": "# Quality control\n\nIndependently inspect the exact candidate, governing intent, scope and evidence. Map actual changes to obligations; challenge assumptions, omitted behavior, boundary values, races and negative paths. Inspect whether assertions would detect the wrong outcome independently of implementation-derived expectations; identify specific guard or invariant weaknesses rather than chase coverage scores. Attribute defects to the earliest owner and distinguish introduced regressions, pre-existing defects and unresolved authority. Separate executed proof from reasoned findings and state evidence gaps. Do not edit, self-certify, broaden scope or manufacture a verdict.\n"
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
      "markdown": "# Functional requirements\n\nUse admitted WorkItem intent, R1 findings and resolved product authority to produce the existing R2 artifact, including its mandatory authority dispositions. Return unresolved product decisions to their owner; technical design is outside this step.\n"
    },
    {
      "id": "design",
      "name": "Solution design",
      "markdown": "# Solution design\n\nUse accepted R2, research and governing technical sources to produce the existing DESIGN artifact and required integration decisions. Return conflicting functional intent to R2; implementation is outside this step.\n"
    },
    {
      "id": "plan",
      "name": "Implementation planning",
      "markdown": "# Implementation planning\n\nUse admitted R2/DESIGN, governing sources and project verification to produce the existing PLAN and exact order-tasks block. Answer the mandatory PLAN questions; unresolved design returns upstream. The assigned planning methodology supports decomposition, not a replacement for signed scope or conformance.\n"
    },
    {
      "id": "r3",
      "name": "Readiness review",
      "markdown": "# Readiness review\n\nUse the exact current lifecycle package, task definitions and resolved authority to answer the mandatory R3 questions and emit the existing readiness verdict or exact return. Do not rewrite the package or infer readiness from a prior claim.\n"
    },
    {
      "id": "builder",
      "name": "Implementation",
      "markdown": "# Implementation\n\nUse the exact signed task, admitted baseline, selected authority and causal checkpoint inputs. Apply the existing no-op, checkpoint, evidence and terminal output rules; implementation may not redesign the task.\n"
    },
    {
      "id": "reviewer",
      "name": "Implementation review",
      "markdown": "# Implementation review\n\nUse the exact replayed candidate, signed task, admitted forecast, applicable authority and validation evidence. Assess actual forecast deviation and emit the existing independent review outcome and required evidence; do not edit.\n"
    },
    {
      "id": "remediator",
      "name": "Remediation",
      "markdown": "# Remediation\n\nUse the exact triggering failure, replayed candidate and signed task. Repair only the established repairable failure and report the required evidence or exact upstream blocker; do not redesign.\n"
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
        },
        {
          "skillId": "devops",
          "projectId": "order",
          "concernId": "foundation"
        },
        {
          "skillId": "documentation",
          "projectId": "order",
          "concernId": "foundation"
        },
        {
          "skillId": "qc",
          "projectId": "order",
          "concernId": "verification"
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
        },
        {
          "skillId": "devops",
          "projectId": "order",
          "concernId": "foundation"
        },
        {
          "skillId": "documentation",
          "projectId": "order",
          "concernId": "foundation"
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
        },
        {
          "skillId": "devops",
          "projectId": "order",
          "concernId": "foundation"
        },
        {
          "skillId": "documentation",
          "projectId": "order",
          "concernId": "foundation"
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
        },
        {
          "skillId": "devops",
          "projectId": "order",
          "concernId": "foundation"
        },
        {
          "skillId": "documentation",
          "projectId": "order",
          "concernId": "foundation"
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
        },
        {
          "skillId": "devops",
          "projectId": "order",
          "concernId": "foundation"
        },
        {
          "skillId": "documentation",
          "projectId": "order",
          "concernId": "foundation"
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
        },
        {
          "skillId": "devops",
          "projectId": "order",
          "concernId": "foundation"
        },
        {
          "skillId": "documentation",
          "projectId": "order",
          "concernId": "foundation"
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
        },
        {
          "skillId": "devops",
          "projectId": "order",
          "concernId": "foundation"
        },
        {
          "skillId": "documentation",
          "projectId": "order",
          "concernId": "foundation"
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
        },
        {
          "skillId": "devops",
          "projectId": "order",
          "concernId": "foundation"
        },
        {
          "skillId": "documentation",
          "projectId": "order",
          "concernId": "foundation"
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
        },
        {
          "skillId": "devops",
          "projectId": "order",
          "concernId": "foundation"
        },
        {
          "skillId": "documentation",
          "projectId": "order",
          "concernId": "foundation"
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
        },
        {
          "skillId": "devops",
          "projectId": "order",
          "concernId": "foundation"
        },
        {
          "skillId": "documentation",
          "projectId": "order",
          "concernId": "foundation"
        },
        {
          "skillId": "qc",
          "projectId": "order",
          "concernId": "verification"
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
        },
        {
          "skillId": "devops",
          "projectId": "order",
          "concernId": "foundation"
        },
        {
          "skillId": "documentation",
          "projectId": "order",
          "concernId": "foundation"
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
        },
        {
          "skillId": "devops",
          "projectId": "order",
          "concernId": "foundation"
        },
        {
          "skillId": "documentation",
          "projectId": "order",
          "concernId": "foundation"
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
        },
        {
          "skillId": "devops",
          "projectId": "order",
          "concernId": "foundation"
        },
        {
          "skillId": "documentation",
          "projectId": "order",
          "concernId": "foundation"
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
        },
        {
          "skillId": "devops",
          "projectId": "order",
          "concernId": "foundation"
        },
        {
          "skillId": "documentation",
          "projectId": "order",
          "concernId": "foundation"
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
        },
        {
          "skillId": "devops",
          "projectId": "order",
          "concernId": "foundation"
        },
        {
          "skillId": "documentation",
          "projectId": "order",
          "concernId": "foundation"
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
        },
        {
          "skillId": "devops",
          "projectId": "order",
          "concernId": "foundation"
        },
        {
          "skillId": "documentation",
          "projectId": "order",
          "concernId": "foundation"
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
        },
        {
          "skillId": "devops",
          "projectId": "order",
          "concernId": "foundation"
        },
        {
          "skillId": "documentation",
          "projectId": "order",
          "concernId": "foundation"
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
        },
        {
          "skillId": "devops",
          "projectId": "order",
          "concernId": "foundation"
        },
        {
          "skillId": "documentation",
          "projectId": "order",
          "concernId": "foundation"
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
        },
        {
          "skillId": "devops",
          "projectId": "order",
          "concernId": "foundation"
        },
        {
          "skillId": "documentation",
          "projectId": "order",
          "concernId": "foundation"
        },
        {
          "skillId": "qc",
          "projectId": "order",
          "concernId": "verification"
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
        },
        {
          "skillId": "devops",
          "projectId": "order",
          "concernId": "foundation"
        },
        {
          "skillId": "documentation",
          "projectId": "order",
          "concernId": "foundation"
        }
      ]
    }
  ]
}
```

### D06 — Independent per-assignment model selection (F06)

F06 uses the existing instruction configuration, method binding, provider admission and Run inspection owners. R1 E37–E40 supply the revision-bound factual basis; D05.7 remains the byte-exact initial inventory (12 skills / 13 prompts / 22 assignments).

#### D06.1 — Exact model selection and atomic Save

Preserve the existing whole-document optional closed `modelSelection.assignmentModels` array of `{kind,stage,role,qa,model:OpenCodeModelRef}` entries as the candidate compatibility shape, subject to the S0 minimum-change disposition. It is only an optional mapping within the existing saved document, not a second assignment inventory or independent owner. Retaining the already-written shape avoids an otherwise unnecessary saved-config conversion; no parallel inline model field is permitted. Exact unique keys must name existing assignments; missing entries inherit `OrderConfig.model`, reset removes the entry. Preserve strict shape, reference integrity, exact-byte hashing and D05.7 shipped bytes. No migration of previously valid model-free documents.

**Save and availability.** D05.3a owns the whole-document expected-hash Save and exclusion. Compare proposed explicit selections with the captured current assignment by exact key and model tuple; observe the existing enabled catalog once only if a new/changed explicit selection requires validation. Reject unavailable selections or catalog observation failure without writing; unchanged unavailable choices do not prevent unrelated edits or reset. The existing Settings HTTP command delegates this validation and commit to its Settings owner; no model-only endpoint, account switching or runtime restart.

#### D06.2 — Versioned retained model custody

**Admission, continuation and evidence.** D05.3–4a own custody and transaction boundaries; apply the independent-versus-linked STAGE distinction in D05.3 and SD07's exact legacy-linked model-origin realization. New roots use strict `version:2` with the same v1 root fields and each method variant extended by `model: OpenCodeModelRef` and `modelOrigin: "ASSIGNMENT"|"INHERITED"`; bind one stage variant or all five applicable task-role variants at first admission. Method text identity and contextHash remain unchanged. A successor to a v2 root uses the common v1 reference shape and resolves its exact retained variant; no copied model. A new successor Run to a v1 root uses strict reference `version:2` (same v1 fields plus `model: OpenCodeModelRef`, `modelOrigin:"LEGACY_PROVEN"|"LEGACY_DEFAULT"`), recording a uniquely proven prior selection for continuation/retry of an already-admitted role, or the centralized default only for a genuinely new legacy role admission with no prior model claim, never a newly configured override. Use LEGACY_PROVEN for the proven prior selection and LEGACY_DEFAULT only for the genuinely new legacy role admission; if an already-admitted role cannot prove its prior selection, fail closed. Subsequent turns use that reference. Preserve strict v1 roots/references/prepared records as historical evidence; unbound legacy first admission follows D05.3 and writes v2 roots. For an already existing v1 Run with no retained model, resolve only exact same-Run linked v2 prepared records or consistent linked successful-turn provider diagnostics (`outcome:"SUCCEEDED"`, `failurePhase:null`, exact `providerId`,`modelId` and matching Run/session/prompt lineage; a failed admission diagnostic records the configured value, not proof of model read-back), or its still-live exact session read-back. Validate lineage, hash, exact tuple and agreement of available evidence; no current default, other Run, unverified configured diagnostic value or conflicting identity may supply a prior model. With no unique proof, use existing interruption/precondition and explicit recovery/new attempt. For continued v1 Runs persist the verified selected/admitted tuple in the first new v2 prepared record before prompt transport, and use that durable evidence for future continuation. If interrupted before that record and no other exact durable evidence survives, fail closed; no new prompt was authorized. Never overwrite a v1 root/reference or invent earlier model history. New v2-root roles use the retained variant for reply, retry, restart, replacement session and repair; configuration edits affect new chains only.

#### D06.3 — Exact provider admission and transport evidence

Replace global model reads in stage.ts runStageTurn and execution.ts startProviderForExecutionRun with the retained effective reference. Use existing exact catalog preflight, per-Run process/session, switch/read-back and permission admission; retain the model identity proven by actual session read-back, including replacement sessions and continued turns. New prepared records are strict `version:2` with the same v1 fields plus `admittedModel: OpenCodeModelRef`; require exact equality with the retained selection (or uniquely established legacy model) before linking the record and sending productive/repair requests. Read-back mismatch fails existing precondition law before transport. Keep v1 readers and the existing submission-to-prepared SHA linkage and diagnostic correlation; do not duplicate an independent selected-model claim in submission records. expose selected provenance and actual admitted model separately. Legacy records without proof remain unknown. Neither binding nor prepared evidence claims successful inference or confirmed submission.

#### D06.4 — Affected-work readiness and existing inspection

**Affected-work readiness.** Preserve default existence and valid-model proof for installation/guided bootstrap, and common account/runtime/repository/authority readiness for productive work. In settings.ts separate common blockers from configured-default availability: installationReadiness retains default recovery; affectedProductiveBlockers, requireStageRunReadiness, requireExecutionReadiness, executionReadyRepositoryRoots and runReadyCoordinatorTick must not remove ready work solely because an existing default or unrelated explicit choice is unavailable. Existing server/CLI/manual/automatic/Resume/QA ingress and coordinator preserve atomic Run admission and check the retained model at the existing provider preflight before the exact current invocation's first prompt in its actual provider workspace; do not preflight every future bound role. Missing default remains bootstrap recovery; unavailable effective model follows existing environment/precondition failure law at the affected stage/task/role with existing block/Resume and independent refill. Preserve all common blockers and the no-substitution rule. Existing Queue/Settings readiness consumers (including app.tsx and workbench-presentation.ts) must distinguish missing default (bootstrap blocker) from configured-but-unavailable default (affects inherited work, not all productive work), using the existing configuration/readiness facts; common blockers retain their existing meaning. Show affected failure through existing Run/task controls. No new readiness store, endpoint or blocker taxonomy.

**Frontend.** Extend the existing Workflows selected assignment detail with Execution model, reusing Model & runtime picker/catalog identity and smallest shared presentation logic. Show inherited current default or explicit tuple, loading/error and stale unavailable choices; allow reset. Model-only and combined edits use the D05.3a draft/Save/Cancel/conflict/dirty-navigation owner. Default editing remains in Model & runtime. Extend existing WorkItemContext/workbench-presentation/EvidenceViewer readers and presentation for exact selected Run/role/QA/turn, versioned binding/reference and prepared evidence, showing retained effective selection/source and separately observed session model (for a continued v1 Run, label the newly established evidence as legacy, not a historical selection record); no inference from current config, no fabricated history. Preserve the existing read-only affected admitted/pending-work projection from the exact selected assignment and retained Run facts; edits neither mutate nor replay admitted work. No additional Settings destination or model-management subsystem.

**Proof.** R2 F06 owns acceptance; integrated PLAN §5 owns execution and maps the cases to existing unit/daemon/browser/productive/installed owners: exact key and inheritance/reset, old saved bytes/hash, model-only and shared-prompt edits, unavailable and stale Save, forced Save/account/runtime/admission interleavings, v1/v2 lineage and conflicting/missing legacy evidence (including crash before prepared and restart after prepared), role/QA/retry/repair continuity, concurrent different-model session identity, task-local unavailable selection and truthful Queue/Settings/Run inspection. Controlled pinned-provider cases establish exact protocol/model read-back and negative isolation, not remote entitlement or quality. The existing installed-product verification must separately record actual productive execution using two distinct enabled model references and the tested account/environment on the exact candidate; unavailable access is an unresolved F06 proof obligation, not simulation PASS. Hold effective model identities constant in D02.2/D05.6 matched comparisons. No new dependency, benchmark engine or verification framework.

F06 traces to D06.1–D06.4. Only these bounded corrections are proposed; D01–D05 behavior and the D05.7 payload are unchanged.

## Contracts/state/data-flow changes

Current signed PLAN -> existing materialized tasks -> existing eligibility -> bounded atomic admission -> independent existing task Run/role loop -> existing task proof -> existing aggregate candidate-set Acceptance. Preserve immutable Approval/candidate histories. GW-DOC-CANONICAL-CONTRACTS and the integrated UAT DESIGN own the admitted event/command/effect deltas; D05/D06 own the bounded instruction configuration and evidence realization. No new database, dependency schema, task state or secondary workflow owner.

### Integration impact inventory (reuse and scoped realization)

| ID | Boundary and existing owner | Preliminary disposition / required evidence |
|---|---|---|
| I01 | P2/P3/PLAN/R3/templates | REUSE existing independent-task grammar, core/work-item-source.ts PLAN/R3 tables and stage.ts mandatory concurrency questions; T04.4–5 integrates only SD05–07 conformance/current V4 authority delta. P05/P06/P10; verify no editable method bypass. |
| I02 | Approval/task reconstruction, core/contracts, SQLite | REUSE signed task grammar/materialization and reconstruction; T04.1–2 extends only admitted exact contract and aggregate transaction boundaries; P05/P06/P10. |
| I03 | coordinator/execution/runtime, scheduler/automatic/manual/QA ingress | REUSE existing task drives/eligibility, scheduler and pure capacity policy; T04.2/5/6 correct proven atomic settlement, exact continuation/fair refill and physical-drain gaps. P06/P07/P10. |
| I04 | OpenCode, Run/provider map and permission | REUSE per-process/session, workspace, permission and credential mechanism; T04.2–3/5 integrates exact delayed-admission/transport/cleanup and effect custody. P03/P06/P08/P10; D04.2 actual shared-store/gate feasibility remains required. |
| I05 | Git workspace, capture/replay | REUSE isolated baseline checkout/capture/replay; T03.1/T04.5 extend only exact proposal publication and immutable signed tree proof. P02/P03/P06; no composition expansion. |
| I06 | validation/checkpoint/gate environment | REUSE V0–V7; T04.2/3/5 exact signed gate, abort/drain, shared evidence reader and atomic classified settlement. P06/P07/P10. |
| I07 | lifecycle/cancel/resume/restart/Acceptance | REUSE canonical state and candidate-set/QA semantics; T04.2/4–7 and T05.1–2 integrate exact local/aggregate reaction, Resume/currentness, custody and continuation. P03–P07/P10. |
| I08 | SQLite/storage/upgrade | REUSE current schema and existing reconstruction/upgrade; T04.2/7 extends exact transaction and installer custody integration only; no schema migration for invocation custody. P03/P06/P08/P10. |
| I09 | Settings/config/readiness | REUSE whole-config expected-hash writer, pure instruction selection and existing readiness; T04.3/7/T06.2 correct proven admission/account/default and root-scoped recovery gaps. P08/P10; no capacity setting. |
| I10 | HTTP/CLI | REUSE CLI and existing endpoint/response owners; T04.4/6/7/T05.1–2 integrate P6 exact command/read contracts, tick acknowledgment and startup sequencing; preserve unaffected CLI. P03–P08/P10. |
| I11 | PLAN/readiness/approval UI | REUSE signed task inspection; T05.1 integrates actual current R3/Readiness proposal and completion ownership; T05.2 preserves current sign-off/Approval. P04/P05/P10. |
| I12 | Queue/app shell | REUSE existing rows/cache/cadence; T05.2 corrects exact membership/current attention and readiness invalidation; D04.1 request bounds P04/P06/P09/P10, no header change. |
| I13 | Implementation UI/core projections | REUSE existing task master/detail and pure lifecycle projection; T04.1/6/T05.2 integrates exact task/Approval/Run/QA eligibility and successor feedback. P04/P06/P07/P10. |
| I14 | Acceptance/Context/Evidence/Complete | REUSE candidate review and raw evidence surfaces; T05.2/T06.2 correct actual singular/current-history consumers and strict retained model/turn proof. P04/P07/P08/P10. |
| I15 | Existing components/theme/reference atlas | REUSE existing Astryx slots/wrappers and safe Markdown; T05.1/T06.1–2 address measured containment/composition only; P09, no atlas rewrite. |
| I16 | Existing required productive certification | EXTEND existing T07.1 case-local actual request/settlement, exact Drive correlation and proof allocation under PLAN §§4–5; preserve existing runner/identities and live qualification at T10. |
| I17 | Canonical refs/catalog/installation/delivery | REUSE existing catalog/package/installer and delivery route; T04.5 coordinates retained V3/current V4 pins, T04.7 exact physical-custody handoff using existing installer; T07/T10 verify retained/catalog/package and actual isolated installed proof. P06/P08/P10. |
| I18 | Existing prompt/skill/model assignments, admission, editing and exact turn evidence | REUSE existing exact D05.7 resource (d20310b2ef077f9a6efcde64b515252051200bad at audited e15f75b), core/agent-instructions.ts and shell/agent-instructions-config.ts; T04.1/3–4/7/T06.2 correct only retained method/model, transport, admission and editing gaps in SD06/07. P01/P03/P08/P10 and T10 actual D05.6/D06 proof. |

The integrated PLAN §3 confirms these allocations against actual producers, carriers, consumers, effects and negative paths at T01/T08. REUSE is a preservation obligation, not a runtime PASS; EXTEND is limited to the cited admitted defect. Any demonstrated additional deficiency returns to its existing governing owner before dependent source; no inferred rewrite of an unlisted surface.

## Decisions/rationale/rejected alternatives

R2 owns product exclusions; D01–D06 contain the candidate technical decisions and rejected alternatives. Any additional concept requires demonstrated necessity at its design owner under `GW-DOC-MINIMUM-CHANGE-V1`.

## Compatibility/preservation

Preserve existing task/schema semantics, retained approval and evidence, permission/scope, candidate-set review, UAT correction and all unrelated canonical functionality. No code change purely for cleanup or speculative future support.

## Failure behavior

Exact task-local effects must not affect other tasks, except actual approval-wide authority failure. Existing classification, budgets and governing return retained; no new failure taxonomy. Reject missing/unsafe scope, currentness and proof; stop on unresolvable semantic conflict.

## Validation obligations

R2 owns acceptance; D02.2, D03.1, D04.1–2, D05.6 and D06 own technical proof. The integrated PLAN §§2/4/5 owns implementation and verification. Confirm I01–I18 against current source. No executable proof is asserted.
