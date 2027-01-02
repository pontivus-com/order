# Work lifecycle

**Status:** Design baseline
**Canonical concern ID:** `GW-DOC-WORK-LIFECYCLE`  
**Versioned concern ID:** `GW-DOC-WORK-LIFECYCLE-V4`

## 1. Principle

The implementation TODO list is not a backlog of ideas.

A Order `TODO` item is an execution contract that exists only after a factually closed, requirements-complete, designed, planned, independently reviewed, and explicitly authorized work package.

The pre-execution pipeline is therefore intentionally more rigorous than the execution loop.

All packages must satisfy the [GW-DOC-SPECIFICATION-STANDARD](specification-standard.md), every agent stage is governed by [GW-DOC-LIFECYCLE-CONTEXT](lifecycle-context.md), and execution cannot reach `CANDIDATE_DONE` except through the [GW-DOC-VALIDATION-STANDARD-V1](validation-standard.md).

Before implementation, the human owns authoring and every phase decision from IDEA through final approval. Explicit human commands select Research, accept reviewed material and a typed outcome, return to an earlier reached phase or archive. A preapproval selection of R1, R2, DESIGN, PLAN or R3 entitles that phase's established investigation or review Run after its material is ready; a failed start leaves the human-selected phase intact for retry. AI chat, drafts, assessments, semantic objections, conformance findings, document edits and restart do not choose a phase or create execution authority. A Run result is evidence, never a prerequisite or receipt owner for a human decision. Exact identity, reviewed-byte, concurrent-effect and publication-custody checks protect the requested action; they do not grant a model a substantive veto. For `CHANGE`/`DEFECT`, the human may advance R1 with `CONFIRMED`, revise, return or archive; kind-valid analysis closure remains explicit human action. Final approval of the exact executable package alone starts automated implementation and QA. `GW-DOC-CANONICAL-CONTRACTS` owns command, receipt and persistence details.

## 2. Canonical stages

### IDEA

An untrusted observation, request, opportunity, defect report, or implementation discovery.

No production-code changes are authorized.

An idea may remain here indefinitely.

### R1 — Research

Question:

> What is actually true?

R1 establishes current-state facts from the project's authoritative sources and current repository/runtime state.

It should close, as applicable:

- whether the reported problem exists;
- the actual producing boundary or root cause;
- governing ADRs, contracts, plans, and repository rules;
- the relevant producer → carrier → consumer path;
- downstream consumers and invariants;
- whether the work is duplicate, obsolete, or already satisfied;
- unresolved factual questions.

R1 completion values are kind-gated by the pinned WorkItem schema under `GW-DOC-WORK-ITEM-DOCUMENT-SYSTEM`.

For `CHANGE` and `DEFECT`:

- the only newly admissible successful R1 completion is the human-selected `CONFIRMED`, which advances to R2;
- findings that the original claim appears disproven, duplicate or already satisfied belong in the R1 evidence and human dialogue. They do **not** authorize a new `DISPROVEN`, `DUPLICATE` or `ALREADY_SATISFIED` terminal completion or an agent-selected decision to abandon the WorkItem. The operator retains the existing revision, lawful return and explicit archive controls. Previously recorded completions retain their original historical meaning.

For `INVESTIGATION`:

- `INVESTIGATION_COMPLETE`, `DUPLICATE`, and `ALREADY_SATISFIED` are successful terminal outcomes;
- `CONFIRMED` and `DISPROVEN` are not valid successful completions for that kind.

For `AUDIT`:

- `AUDIT_COMPLETE`, `DUPLICATE`, and `ALREADY_SATISFIED` are successful terminal outcomes;
- `CONFIRMED` and `DISPROVEN` are not valid successful completions for that kind.

`NEEDS_DECISION` and `BLOCKED` remain non-success conditions that retain R1 ownership.

`INVESTIGATION_COMPLETE` and `AUDIT_COMPLETE` transition directly to `COMPLETE / COMPLETE` with the corresponding terminal WorkOutcome. They do not manufacture R2/DESIGN/PLAN/R3/EXECUTION work. If remediation is needed, it is represented by a separately governed linked `CHANGE` or `DEFECT` WorkItem.

Promotion and terminalization remain governed by [GW-DOC-LIFECYCLE-CONTEXT](lifecycle-context.md); schema-specific eligibility must be validated before applying the lifecycle transition.

### R2 — Requirements

Question:

> What outcome is required?

R2 defines the required behavior without prematurely choosing implementation mechanics.

It closes:

- required observable outcome;
- business/user reason where material;
- binding behavior;
- acceptance criteria;
- scope;
- explicit exclusions;
- failure semantics;
- security/performance/compatibility constraints where material.

The acceptance criteria established here are later consumed by readiness and verification. Implementation may not rewrite them to fit the resulting code.

R2 assessment obligations are governed by `GW-DOC-LIFECYCLE-CONTEXT`. Missing product intent is exposed to the human and never resolved by agent invention.

### DESIGN

Question:

> What is the correct solution?

Design resolves architectural choices before implementation.

It establishes, as applicable:

- canonical owner;
- data/control flow;
- affected boundaries;
- existing capabilities to reuse;
- behaviors to delete or replace;
- genuinely necessary new concepts;
- downstream implications;
- failure behavior;
- alternatives considered;
- why the selected change is the minimum sufficient architecture-consistent solution.

An implementation worker must not be required to choose among material architectural alternatives.

The design must satisfy the target project's applicable governance and `GW-DOC-MINIMUM-CHANGE-V1`. Its assessment obligations are governed by `GW-DOC-LIFECYCLE-CONTEXT`.

### PLAN

Question:

> Exactly how does the current repository reach the designed state?

The plan translates the design into executable work and defines dependency order and verification.

Every planned implementation unit must be traceable through every applicable authority layer:

```text
P7 plan task
   -> P6 canonical contract/specification
   -> P5 ADR/decision where applicable
   -> P4 technical architecture/requirement
   -> P3 functional requirement
   -> P2 product/user intent
   -> P1 governing principle
```

R1 evidence establishes the current-state facts supporting that chain; it is evidence, not a substitute authority layer. This trace is the lifecycle form of the canonical P7 rule in [GW-DOC-SYSTEMS-GOVERNANCE-PYRAMID-V1](../governance/systems-governance.md).

A plan task without an upstream justification is presumed scope creep.

A requirement without plan coverage means the implementation is incomplete.

The plan also records the expected semantic change surface and required validation gates. Its assessment obligations are governed by `GW-DOC-LIFECYCLE-CONTEXT`.

### R3 — Readiness Review

Question:

> Does the package cover the requested output and only the authorized effects? Where it delegates execution, can a worker deliver it without making a material interpretation or design decision?

R3 is human-owned readiness review. Its stage Run performs the established independent adversarial assessment of R1, R2, Design and Plan; that assessment is evidence for the human's decision, not phase authority or a mandatory verdict for advancement.

R3 verifies at least:

- the package satisfies [GW-DOC-SPECIFICATION-STANDARD](specification-standard.md);
- R1 still matches current repository state;
- requirements match governing authority;
- design satisfies every requirement;
- design preserves canonical ownership;
- design is minimum-sufficient rather than speculative;
- plan completely implements the design;
- plan contains no unrelated work;
- the expected change surface is explicit;
- each requested outcome has an adequate verification method. For delegated work verify independent proof coverage in the proposed tasks, keeping integrated behavior in one cumulative task. Resolve human-only criteria before sign-off under GW-DOC-VALIDATION-STANDARD and GW-DOC-CANONICAL-CONTRACTS §38.1.
- dependencies are explicit and resolved;
- material downstream effects are covered;
- applicable ADRs/architecture rules are identified and satisfied;
- no unresolved decision has been delegated to implementation.

The final adversarial question is:

> What could make the requested output incomplete, violate a binding contract, force a delegated decision or introduce unnecessary work?

Human readiness actions:

- `READY_FOR_SIGNOFF`;
- explicit Return to an earlier reached authoring phase;
- request revision of the readiness document through the established stage dialogue;
- **Accept findings** in R3/ACTIVE authorizes incorporation of every finding in the displayed revision into all relevant documents under `GW-DOC-CANONICAL-CONTRACTS` §11.2 and one independent reassessment after settlement. The operator refines the set in conversation before acceptance. No subset can be accepted. Decisions outside R3 retain their owning action.

Corrections invalidate the previous assessment for sign-off. Keep it and its conversation inspectable. A new assessment, including one with zero findings, leaves R3 interactive. Only explicit human Advance selects AWAITING_SIGNOFF with current reviewed material, independently of the advisory verdict. Advance never applies suggested corrections. Independent validation and final sign-off remain required.

### 2.1 Canonical lifecycle state-transition model

This subsection is the canonical P3 cross-workflow-step state model. It closes the legal transition relation for the WorkItem lifecycle. Lower layers may choose the representation and transaction mechanics, but they may not add another lifecycle transition or reinterpret an event into a different destination.

The state notation below is `STAGE / WorkStatus`. `BLOCKED` is an operational condition of the current owning stage, not another lifecycle stage.

```text
                                  INVESTIGATION/AUDIT R1 terminal outcome
                                  +-------------------------> COMPLETE / COMPLETE
                                  |
IDEA / ACTIVE -- Start Research --> R1 / ACTIVE
                                      |
                                      | human accepts CONFIRMED
                                      v
                                  R2 / ACTIVE
                                      |
                                      | human accepts requirements
                                      v
                                 DESIGN / ACTIVE
                                      |
                                      | human accepts design
                                      v
                                  PLAN / ACTIVE
                                      |
                                      | human accepts plan
                                      v
                                   R3 / ACTIVE
                 +--------------------+---------------------+---------------------+
                 |                    |                     |                     |
 human Return to R1       human Return to R2         human Return to DESIGN human Return to PLAN
                 |                    |                     |                     |
                 v                    v                     v                     v
             R1 / ACTIVE          R2 / ACTIVE          DESIGN / ACTIVE        PLAN / ACTIVE

                                   R3 / ACTIVE
                                       |
                                       | human selects READY_FOR_SIGNOFF
                                       v
                              AWAITING_SIGNOFF / ACTIVE
                                       |
                                       | explicit sign-off of exact current package
                                       v
                                EXECUTION / ACTIVE
                                  |             |
                                  |             | all approved tasks successful
                                  |             v
                                  |       all no-op -> COMPLETE / COMPLETE
                                  |       candidate(s) -> AWAITING_ACCEPTANCE / ACTIVE
                                  |                          | exact independent verification -> COMPLETE / COMPLETE
                                  |<-------------------------+ independently established signed QA correction
                                  |
                                  +---- actual need for upstream work: pause delivery
                                        then human selects R1 | R2 | DESIGN | PLAN | R3
```

Before approval, an unavailable AI operation is an attempt/operation diagnostic, not a model judgment blocking human authoring. Retained BLOCKED history remains inspectable; a safe explicit human decision can restore ACTIVE without model approval. EXECUTION and AWAITING_ACCEPTANCE retain their actual signed delivery/QA hold and Resume laws under `GW-DOC-CANONICAL-CONTRACTS`.

A failed, cancelled or completed stage Run does not select a phase. Recovery may settle exact admitted publication or start the Run entitled by a current human phase decision; it cannot infer another human decision, replay an old zero-Run receipt into a new phase entry, or start a Run after a signed delivery handback. `GW-DOC-CANONICAL-CONTRACTS` owns exact receipts, history and recovery.

### 2.2 Cross-step transition closure

The following table is exhaustive for phase changes. Preapproval human commands commit the selected phase directly and entitle its ordinary stage Run where the destination is R1, R2, DESIGN, PLAN or R3; they do not request another AI conformance verdict. Signed handback follows its separate row below. Content changes invalidate affected material while preserving the selected phase. Operational failures refuse or pause the actual effect and remain actionable without becoming an AI decision about the human's work. `GW-DOC-CANONICAL-CONTRACTS` owns exact command admission and recovery.

| Current stage | Admitted functional event | Result |
|---|---|---|
| IDEA | save/edit Work request only | remain IDEA / ACTIVE |
| IDEA | explicit Start Research | R1 / ACTIVE |
| R1/R2/DESIGN/PLAN/R3 | productive turn, draft/revision, proposed outcome or exact required input | remain current / ACTIVE; no promotion |
| R1 | human accepts reviewed material and `CONFIRMED` | R2 / ACTIVE |
| R1 (`INVESTIGATION`/`AUDIT` only) | human accepts kind-valid terminal analysis outcome | COMPLETE / COMPLETE with that WorkOutcome |
| R2 | human accepts reviewed material and `ACCEPTED` | DESIGN / ACTIVE |
| DESIGN | human accepts reviewed material and `ACCEPTED` | PLAN / ACTIVE |
| PLAN | human accepts reviewed material and `ACCEPTED` | R3 / ACTIVE |
| R3 | human selects `READY_FOR_SIGNOFF` for reviewed readiness | AWAITING_SIGNOFF / ACTIVE |
| R3 | Accept findings under `GW-DOC-CANONICAL-CONTRACTS` §11.2 | stay R3 / ACTIVE through publication and independent reassessment under the same phase selection, with no upstream Run |
| R1/R2/DESIGN/PLAN/R3 or AWAITING_SIGNOFF | explicit human Return to an earlier reached owner | selected owner / ACTIVE; affected proof invalidated |
| any pre-signoff stage or AWAITING_SIGNOFF | source/artifact Save, reconciliation, publication or authority drift | preserve selected phase; update bytes/identity and invalidate affected proof |
| AWAITING_SIGNOFF | inspect/read current or stale package | no transition |
| R1/R2/DESIGN/PLAN/R3 or AWAITING_SIGNOFF | AI completion, block, recommendation, conformance finding or restart | no phase decision; preserve human control |
| AWAITING_SIGNOFF | explicit sign-off of exact current package | EXECUTION / ACTIVE |
| EXECUTION or AWAITING_ACCEPTANCE | independently proved need for upstream work, stale approval, irrecoverable proof or exhausted entitlement | retain signed phase / BLOCKED; pause unauthorized delivery and expose findings/recommended owner |
| EXECUTION or AWAITING_ACCEPTANCE / BLOCKED | explicit human return/reconciliation after exact Approval and effect-drain proof | human-selected reached authoring phase / ACTIVE; signed handback has no automatic authoring Run; fresh final approval required for delivery |
| EXECUTION | all approved tasks successful, exact independent all-no-op proof | COMPLETE / COMPLETE / ALREADY_SATISFIED |
| EXECUTION | all approved tasks successful, at least one CANDIDATE_DONE | AWAITING_ACCEPTANCE / ACTIVE; exact round opened/replaced |
| AWAITING_ACCEPTANCE / ACTIVE | admitted exact independent QA correction request begins for current member | EXECUTION / ACTIVE; bounded independent replay/review/repair/retest |
| AWAITING_ACCEPTANCE / ACTIVE | coordinator VERIFIED with current full membership, independent proof and resolved obligations | COMPLETE / COMPLETE / CANDIDATE_DONE |
| AWAITING_ACCEPTANCE / ACTIVE | actual unresolved proof/prerequisite | AWAITING_ACCEPTANCE / BLOCKED; exact durable hold, no failed task |
| AWAITING_ACCEPTANCE / BLOCKED | exact hold Resume with proved resolution and unchanged authority | AWAITING_ACCEPTANCE / ACTIVE; automatic settlement, no task replay |
| COMPLETE | read/inspect, archive/restore where permitted, or changed/missing historical source observation | remain COMPLETE / COMPLETE |

Repairable TEST_FAILURE, REVIEW_FAILURE and bounded CHANGE_BLOAT remain inside EXECUTION. PRECONDITION_FAILED, unresolved ENVIRONMENT_BLOCKED, human cancellation or exhausted operational/semantic repair block the affected task, not unrelated work. The current Approval remains EXECUTION / ACTIVE while any independent RUNNING or dependency-eligible TODO task can progress (capacity waiting is not blocking); it becomes BLOCKED only when blocked tasks prevent remaining progress. If a required local proof is unavailable, retain the last committed aggregate and expose the actual prerequisite; neither RUNNING nor ACTIVE proves a live effect or permits invented settlement. Recompute from current task facts after each controlling transition, including task-local Resume after actual blocker resolution. P6 §§21/23 separate durable lifecycle from physical capacity while preserving exact recovery entitlement. Exhausted old entitlement cannot Resume; only explicit PLAN reauthorization after all current Approval effects drain, substantive reassessment of the cause and fresh R3/sign-off permit renewed work. Preserve successful and blocked historical evidence. P6 owns exact admission, recovery and atomic settlement.

The table is intentionally explicit about IDEA source editing: recording or refining the Work request does not itself start Research. Only the explicit Start Research transition crosses IDEA -> R1.

### 2.3 Monotonic reached-history law

Lifecycle position and reach history are separate observable facts.

On first entry into a stage, that stage becomes reached. No later return, blocker, retry, source edit, proposal adoption, approval staleness or execution reanalysis removes it from reached history.

Therefore:

```text
enter(stage S)  => reached := reached U { S }

return(upstream) => currentStage := upstream
                    reached      := unchanged
```

`COMPLETE` is terminal and immutable; changed or missing source is a historical diagnostic, not reopening. Current candidate work completes only under §2.4; historical ACCEPT and other admitted completions retain original provenance.

### 2.4 Autonomous QA and verified completion

Exact sign-off is the last routine human authorization. Scheduling, implementation, independent V0–V7, bounded correction, retest and AWAITING_ACCEPTANCE settlement proceed unattended. After any number of involuntary interruptions, automatically continue the remaining authorized work when the daemon runs again and prerequisites are available. Recheck transient unavailability without a manual Resume. Preserve explicit cancellation, genuine blocks and authority changes under §2.2. Independently prove complete current membership and applicable obligations before VERIFIED. Do not merge independent candidate patches implicitly.

Ordinary independent defects are corrected within V0–V7 before a task succeeds. QA settlement reuses that proof; it does not discover new defects by repeating successful reviews. Only an unresolved retained signed finding with applicable supporting evidence can initiate a targeted read-only replay of its exact current candidate, with repair permitted solely after independent classification. Actual unavailable proof or prerequisite holds the QA owner with exact reason and successful task facts intact; exact Resume restores automatic settlement. For tasks signed with the extended operation grammar ([GW-DOC-CANONICAL-CONTRACTS §40](../contracts/canonical-contracts.md)), executable criterion proof is owned there: a no-op member is evidence-only in every round and completes at V1 with zero-diff proof and existing gate/reviewer evidence, with no human reanalysis hold, fabricated proof or waiver; all-no-op remains terminal at V1 and opens no Acceptance. Stale authority, unrecoverable proof, exhausted entitlement or defects beyond signed scope pause delivery and expose the concern for human Return and fresh approval. No fabricated failures, waiver, or redundant review. P6 §38 owns the exact event, proof, custody and atomic settlement law.

Retained human findings and already admitted correction are immutable evidence. Drain the admitted lineage, independently prove resolution against the exact current member or carry unresolved obligations into governed reanalysis; do not invent a human disposition or discard an outstanding obligation. Historical accepted and no-code completions remain terminal. Inspection does not mutate workflow. Later defects use separate governed work; verified completion never performs delivery.

## 3. Explicit sign-off

Only an explicit authorized action may cross the execution authority boundary.

An approval identifies an exact package:

- work item;
- referenced R1 artifact revision/hash;
- referenced R2 artifact revision/hash;
- referenced Design artifact revision/hash;
- referenced Plan artifact revision/hash;
- referenced R3 artifact revision/hash;
- governance set material to execution;
- exact execution-task definitions;
- exact validation contract through the signed task gate ids and material project verification bindings;
- minimum-change forecast through the signed task scope, exclusions and expected change surface;
- approving actor;
- approval timestamp;
- package hash.

For successor SQLite lifecycle work under `GW-DOC-WORK-ITEM-DOCUMENT-SYSTEM`, sign-off also binds the exact selected immutable SOURCE revision on which the package depends. The Git-native source snapshot rule remains operative solely for the pre-cutover installed runtime under its retained predecessor authority. A changed selected SOURCE revision invalidates dependent current approval through the same upstream-freshness mechanism before further productive execution; historical Approval remains immutable.

A material upstream, governance, project-manifest or verification-binding change invalidates the approval automatically. P6 represents the exact package through the signed PLAN/R3 ArtifactRef roots plus their persisted transitive material dependency closure; it does not duplicate every upstream artifact into Approval fields. An admitted `GW-DOC-CANONICAL-CONTRACTS` §11.2 readiness repair likewise rebuilds the current readiness position from the new owning-stage ArtifactRef closure and recomputes the package hash; no existing Approval or historical hash is edited.

```text
current resolved material source set/bytes
              !=
signed PLAN/R3 material dependency closure
              |
              v
       APPROVAL_STALE
```

An unrelated repository commit that leaves the resolved material source set and bytes unchanged does not by itself stale approval; the approved baseline commit remains the execution baseline. Execution may not continue under a stale approval.

## 4. TODO materialization

`TODO` is generated from signed-off execution-task definitions.

The plan remains the design/implementation authority for what should be changed. The materialized `ExecutionTask` is the canonical execution-boundary contract: it carries only what the worker and coordinator need to execute and verify one approved unit.

Each execution task includes, at minimum:

- task identity;
- approval identity;
- objective;
- authorized scope;
- explicit exclusions;
- acceptance criteria;
- dependencies;
- expected semantic change surface;
- prescribed logical validation gates;
- relevant authority/artifact references.

The implementation worker cannot create additional execution tasks.

## 5. Discoveries during execution

An implementation or review agent may discover unrelated facts.

Those become observations linked to the originating run:

```text
execution observation
        |
        v
       IDEA
```

They do not become TODO items and cannot be folded into the active task.

Any discovered work must traverse the complete lifecycle before execution authority exists.

## 6. Promotion rules

State changes are semantic transitions, not arbitrary status assignments.

Examples:

- `complete_research(...)`;
- `accept_requirements(...)`;
- `approve_design(...)`;
- `complete_plan(...)`;
- `submit_readiness_review(...)`;
- `sign_off(...)`;
- `materialize_execution_tasks(...)`.

Each transition validates its prerequisites.

Impossible states should be structurally difficult to represent.

## 7. Order v1 functional requirements

The following are the stable R2/P3 functional requirement identities for the already-approved v1 behavior. They refine the product intent `GW-P2-CONTROLLED-WORK` from [GW-DOC-SYSTEM-BRIEF-V1 §9](../product/system-brief.md); they do not introduce new product behavior. Detailed architecture and exact contracts remain owned by P4-P6.

### GW-FR-001-GOVERNED-LIFECYCLE
<!-- order-requirement:GW-FR-001-GOVERNED-LIFECYCLE -->

**Required behavior:** work progresses only through the canonical IDEA → R1 → R2 → DESIGN → PLAN → R3 → explicit sign-off → execution lifecycle, with each stage constrained to its own decision boundary.

**Acceptance criterion:** phase selection, advancement, return and kind-valid analysis closure require the exact human command even when no AI Run exists. Chat, model verdicts, edits, freshness and recovery never supply that command. Explicit final approval alone materializes execution authority; signed implementation, independent correction and QA then run automatically.

**Failure/negative behavior:** conversation, agent completion, or scheduler activity alone must never create execution authority or skip a lifecycle stage.

### GW-FR-002-REPRODUCIBLE-AUTHORITY
<!-- order-requirement:GW-FR-002-REPRODUCIBLE-AUTHORITY -->

**Required behavior:** every approved execution task is reproducibly derived from exact committed authority, plan, readiness and verification material.

**Acceptance criterion:** the signed package can be reconstructed from stable authority references, exact project artifact bytes at one project execution baseline, and independently committed, selected Order-owned authority bytes under `GW-DOC-CANONICAL-CONTRACTS`. A material change to either applicable source or verification binding makes the approval stale.

**Failure/negative behavior:** uncommitted material authority, unresolved references, stale material, or duplicated semantic ownership must block sign-off/execution rather than be inferred or copied into a parallel authority model.

### GW-FR-003-DURABLE-BOUNDED-EXECUTION
<!-- order-requirement:GW-FR-003-DURABLE-BOUNDED-EXECUTION -->

**Required behavior:** Order durably owns task/run state outside model sessions and executes only exact authorized tasks under their dependencies, scope, exclusions and baseline. Bounded concurrent independent tasks are admitted from the signed task set under existing dependency eligibility, each from its immutable Approval baseline and never from another task's candidate bytes.

**Acceptance criterion:** eligible work starts through the canonical atomic task/run transition; interruption/restart recovers from durable Order state; retries/remediation remain bounded by the validation policy.

**Failure/negative behavior:** provider-session state, worker claims/leases, an abandoned workspace, or an implementation agent must not become an alternate execution authority or expand the signed task.

### GW-FR-004-INDEPENDENT-VALIDATION
<!-- order-requirement:GW-FR-004-INDEPENDENT-VALIDATION -->

**Required behavior:** candidate completion requires prescribed deterministic gates plus independent semantic review, architecture/governance validation and minimum-change validation.

**Acceptance criterion:** the V0-V7 flow reaches `CANDIDATE_DONE` only after all applicable evidence is current and successful; failures are classified and routed according to [GW-DOC-VALIDATION-STANDARD-V1](validation-standard.md).

**Failure/negative behavior:** builder self-attestation, stale green evidence, skipped required gates, blind repair of design/spec defects, or unlimited semantic retries must never count as completion.

### GW-FR-005-LOCAL-WORKBENCH
<!-- order-requirement:GW-FR-005-LOCAL-WORKBENCH -->

**Required behavior:** one local browser workbench exposes the governed lifecycle, authority/evidence inspection, conversational draft refinement and exact stage decisions, readiness inspection, explicit exact sign-off, autonomous QA evidence and genuine hold recovery over daemon-owned state. The same workbench supports light and dark appearance with an operator-selectable `System | Light | Dark` preference; `System` is the default and follows the operating-system/browser color-scheme preference.

**Acceptance criterion:** the local UI can perform the v1 human interaction surface defined by [GW-DOC-TECHNICAL-ARCHITECTURE §18](../architecture/technical-architecture.md) through the canonical loopback HTTP contract, while the daemon remains the sole workflow-state-mutating process. Light and dark modes are visually distinct across the workbench chrome, controls and governed content/status surfaces; an explicit Light or Dark choice survives reload for that browser profile, while System restores live system-following behavior.

**Failure/negative behavior:** browser-local workflow state, direct browser Git/SQLite/OpenCode access, remote/multi-user hosting, hidden sign-off, or a second transport/state machine is not permitted in v1. Appearance preference is presentation-local state only: it must not alter lifecycle semantics, daemon state, persisted Order domain state, HTTP contracts or canonical work artifacts.

### GW-FR-006-MINIMUM-VERIFIED-CANDIDATE
<!-- order-requirement:GW-FR-006-MINIMUM-VERIFIED-CANDIDATE -->

**Required behavior:** successful autonomous execution yields the minimum sufficient independently verified result for the exact signed package and settles verified completion, without downstream delivery.

**Acceptance criterion:** the actual diff remains within authorized scope/change surface, passes V2/V5/V6/V7, retains required evidence/workspace for inspection, and terminates with the canonical candidate result.

**Failure/negative behavior:** unrelated cleanup, speculative abstraction, compatibility/fallback machinery, automatic commit/push/PR/merge/deploy, or materially larger unapproved scope must not be folded into the active task.

### GW-FR-007-GUIDED-PRODUCTIVE-BOOTSTRAP
<!-- order-requirement:GW-FR-007-GUIDED-PRODUCTIVE-BOOTSTRAP -->

**Required behavior:** Order provides one purpose-built guided productive installer that owns the complete first-run bootstrap as one continuous operator experience. The root `install.sh` is only the minimal bootstrap needed to obtain the pinned installer runtime and transfer control to that installer; it is not the product setup workflow and must not delegate first-run configuration to a separate post-install CLI command. Any credential, model or filesystem choices that require operator intent are collected inside the installer itself; after it reports success, ordinary Order use requires no separate provider-login command, setup command, model environment variable, daemon-start command or other mandatory setup step.

**Acceptance criterion:** successful installation leaves the exact pinned application/runtime installed, Order's private OpenCode credential namespace usable, one exact provider/model persistently selected, repository-access policy persistently configured, the productive daemon running under the supported user-level supervisor, and `order status` healthy. Re-running the same productive install command is the supported update path. During beta, a supported prior Order configuration is upgraded in place by retaining every still-valid existing choice and supplying only newly introduced fields from the current canonical default when no new operator intent is required. If an already-configured v1 target is itself an exact Git root but lacks the newly required project manifest, the installer retains that target and materializes the minimum current manifest from deterministic existing repository facts: project identity from the Git-root basename and root `AGENTS.md` as P1 authority when that file exists. It must not invent project refs, concerns, gates or additional authority classification, and a later update failure removes a manifest created by that attempt. When a previous repository-access field used an older broad-parent representation that is not itself an exact Git root, the installer may narrow it only from exact repositories already evidenced by persisted legacy WorkItems and still covered by the old target root; it must not recursively discover repositories. Only when no exact Git target can be established from retained configuration/evidence may the installer ask for the now-required exact target-repository choice. Private provider credentials are retained. Persisted workflow state that cannot be truthfully transformed into the current schema may be archived and reinitialized by the installer rather than fabricated or allowed to block the update.

**Failure/negative behavior:** installation/update must not print success while provider/model configuration is absent, the daemon is offline, repository access is undefined, or further mandatory shell exports/commands are required. A supported previous configuration must not fail merely because a newly introduced field is absent, and update must not force the operator to re-enter still-valid configuration. Order must not solve this by inheriting ambient OpenCode configuration/credentials, silently selecting a model, fabricating historical workflow/source/sign-off semantics, or hiding an incompatible persisted-state transition.

### GW-FR-008-GOVERNED-REPOSITORY-ACCESS
<!-- order-requirement:GW-FR-008-GOVERNED-REPOSITORY-ACCESS -->

**Required behavior:** the operator explicitly controls the finite set of exact target Git repositories Order may govern and, separately, which additional roots a pre-signoff STAGE agent may read as external reference material.

**Acceptance criterion:** every WorkItem repository equals one configured exact Git top-level realpath with a valid root project manifest; the configured target set supplies the deterministic project catalog without recursive repository discovery. A Run still has one authoritative target repository/workspace. Optional reference roots grant only read/glob/grep access during STAGE through the provider's explicit external-directory permission boundary; post-signoff BUILDER, REVIEWER and REMEDIATOR Runs remain confined to the governed target checkout and signed change surface.

**Failure/negative behavior:** Order must reject repositories not explicitly configured as targets, must not recursively interpret a broad parent directory as a target-project catalog, must not treat reference-root bytes as project authority merely because they are readable, and must never convert repository/reference discovery configuration into unrestricted external mutation or post-signoff cross-repository access.

These eight requirements are the R2 acceptance authority consumed by P7 `acceptanceRefs`. P4/P5/P6 may constrain how they are realized but may not weaken them.

