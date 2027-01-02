# Lifecycle context resolution and continuous conformance

**Status:** Binding design standard
**Canonical concern ID:** `GW-DOC-LIFECYCLE-CONTEXT`  
**Versioned concern ID:** `GW-DOC-LIFECYCLE-CONTEXT-V6`

## 1. Purpose

The systems governance pyramid defines authority. This standard owns the context and conformance obligations of stage Runs and signed execution. Human phase authority is owned by `GW-DOC-WORK-LIFECYCLE`; resolving context or judging an artifact does not select a phase.

Order must not solve context propagation by copying the whole pyramid into every document or prompt.

Instead:

1. canonical project artifacts remain the source of truth;
2. Order resolves the authority applicable to the current stage;
3. Order projects the minimum sufficient context needed for that stage;
4. the agent operates only within the stage's decision boundary;
5. the assistant reports conformance findings against applicable higher authority;
6. the human directs authoring phases; final explicit package approval admits automated execution.

The central invariant is:

```text
AUTOMATED_EXECUTION(package)
iff
current explicit human approval and valid executable signed authority
```

## 2. Canonical sources versus runtime context

A lifecycle artifact owns only the semantics of its own layer.

It should contain:

- the decisions or requirements that layer owns;
- references to the higher authority that constrains it;
- explicit scope, exclusions, and downstream obligations needed to prevent reinterpretation.

It should not copy or restate the entire upstream governance chain.

Order therefore distinguishes:

```text
CANONICAL AUTHORITY
project artifacts + Order defaults/overrides
        |
        v
RUNTIME CONTEXT RESOLUTION
        |
        v
minimum sufficient stage context
        |
        v
agent execution
```

The runtime context is an ephemeral projection over canonical sources. It is not a second source of truth and must not become a parallel requirements, architecture, contract, or plan store.

Selected source content may be materialized into an agent prompt for execution, but its authority remains the referenced canonical source.

For the successor SQLite WorkItem under `GW-DOC-WORK-ITEM-DOCUMENT-SYSTEM`, the **selected immutable SOURCE revision** is the canonical originating input. It is not project P2–P6 authority by mere presence. The WorkItem projection carries derived classification and current human phase, never a substitute for the human SOURCE narrative. The retained V5 edition governs pre-cutover Git-native WorkItem snapshots.

## 3. Minimum sufficient context rule

An authority source belongs in a stage context only when it is required to:

1. define the current task;
2. constrain a decision the current stage is permitted to make; or
3. validate the artifact produced by the stage.

Unrelated authority is omitted.

This rule exists to prevent both under-context and context bloat.

Order must never use "include everything" as the default context policy.

## 4. Stage context resolution

Before invoking an agent, Order resolves:

- current lifecycle stage;
- the exact selected WorkItem SOURCE revision and pinned authoring schema where `GW-DOC-WORK-ITEM-DOCUMENT-SYSTEM` applies;
- applicable project-defined engineering concern ids;
- pyramid layer(s) the stage may create or modify;
- applicable P0 rules;
- resolved P1 defaults, project extensions, and overrides;
- applicable higher project authority;
- current work-item scope and exclusions;
- relevant validated upstream artifacts;
- repository/runtime evidence permitted for the stage;
- required mechanical sensors;
- semantic conformance questions;
- decisions the stage may make;
- decisions the stage must not make;
- expected artifact/output;
- operation admission and assessment scope.

Concern applicability is resolved before authority projection according to [GW-DOC-TECHNICAL-ARCHITECTURE](../architecture/technical-architecture.md). Concerns are project-defined applicability metadata and do not create separate workflows.

Authority applicability is deterministic. Mandatory Order kernel, inherited defaults, exact schema pins and current integration law resolve only against the admitted Order distribution catalog. Project concern sources, precedence, overrides/extensions and R2 REFERENCE/DELTA owners resolve only through the validated target manifest and repository. Explicit stage/task refs resolve through the exact project binding when declared, otherwise through an exact admitted and applicable Order catalog binding. Preserve selection purpose until source resolution; a project alias cannot satisfy a mandatory Order pin, and the same spelling from both origins must not collapse. An invalid project binding never falls back. Unresolved or ambiguous authority is incomplete context; agents never search prose or infer a source. The carrier and exact closure law are owned by `GW-DOC-CANONICAL-CONTRACTS`.

The applicable source set is the union of:

1. the current selected WorkItem SOURCE revision when the stage depends on originating work intent;
2. the pinned WorkItem-schema template/instruction when the stage must author a governed output format;
3. mandatory sources defined by the current stage policy;
4. explicit upstream authority references;
5. authority-map dependencies of those references; and
6. current repository/runtime evidence explicitly required by the stage.

The exact immutable SOURCE revision and its dependency identity participate in conformance freshness even when minimum-context projection omits its human narrative from later-stage prompts. That prevents a downstream stage from remaining conformant to intent bytes that have changed upstream.

An agent does not select governing sources by deciding what "seems relevant." If the authority graph cannot resolve a required dependency, the context is incomplete.

If required authority is missing, contradictory, stale, or cannot be resolved, the agent is not invoked for productive work.

## 5. Context completeness gate

Every agent invocation has a pre-execution context gate.

The gate proves:

- the lifecycle stage is known;
- the stage's decision boundary is known;
- any required source-backed WorkItem snapshot is readable, valid, reconciled to the current WorkItem identity/classification, and resolved under its pinned schema/template;
- required upstream authority exists;
- inherited defaults and explicit overrides have been resolved;
- referenced material authority is current enough for the task;
- required scope and exclusions are present;
- required sensors/validation obligations are known;
- no unresolved higher-order decision has been delegated to the agent.

Failure refuses the unavailable AI operation and identifies its prerequisite. It does not return the human's authoring phase or replace a human decision. Signed delivery follows its separate pause/reauthorization law.

A prompt cannot compensate for an invalid context package.

### Interactive stage runs

The stage Run entitled by `GW-DOC-WORK-LIFECYCLE` uses the applicable context and methodology to research, draft, clarify or assess. A context failure refuses that Run operation and reports its prerequisite under `GW-DOC-CANONICAL-CONTRACTS`; it does not decide the phase.

Interactive conversation does not become canonical authority.

When user input supplied through an interactive Run changes an authority artifact, Order must:

1. represent the change as the current working draft, without writing during refinement;
2. require exact human stage acceptance for lifecycle output or distinct permanent-authority consent for governance;
3. publish only accepted bytes and record the ArtifactRef, or prove unchanged accepted material without a write;
4. invalidate affected downstream conformance;
5. internally re-resolve stage context before the next entitled turn.

Direct narrative editing follows `GW-DOC-MARKDOWN-WORKBENCH`. An admitted guarded SOURCE or role Save selects an immutable revision, invalidates its affected dependent context and leaves the human phase unchanged; the next entitled turn resolves current material afresh. Editing eligibility and exact write custody remain with their owning documents.

Interactive chat text remains non-canonical. If a conversation materially changes originating intent or project authority, the operator must explicitly Save the selected SOURCE revision or adopt the change at the actual project authority owner before later stages may rely on it.

A resumed provider session may be used only inside the same Order Run and lifecycle stage. For successor SQLite work, productive continuation requires the exact selected SOURCE revision to match the Run's resolved context identity; a changed selection requires fresh context and admission before productive continuation. A material human clarification of originating request/P2 intent is not promoted merely because it was received as Run input: it must first be adopted into the WorkItem source or another canonical project authority under `GW-DOC-WORK-ITEM-DOCUMENT-SYSTEM`. If the session is lost, the stage must be reconstructable from the immutable selected SOURCE and upstream revisions, canonical authority, persisted evidence and unresolved questions.

`WAITING_FOR_INPUT` is a Run condition, not a lifecycle stage.

## 6. Lifecycle-stage and execution/review decision boundaries

The subsections below describe more than one decision-boundary class and must not be read as one flat `WorkStage` enumeration:

- `IDEA`, `R1`, `R2`, `DESIGN`, `PLAN` and `R3` are pre-sign-off canonical WorkItem stages;
- `IMPLEMENT`, `TEST / MECHANICAL VALIDATION` and `INDEPENDENT REVIEW` are post-sign-off execution/validation roles or boundaries operating under canonical `EXECUTION`;
- `AUDIT` describes the Audit work-kind evaluation boundary and does not add another canonical lifecycle stage.

The canonical cross-step WorkItem transition relation remains owned by `GW-DOC-WORK-LIFECYCLE`.

### IDEA

**Purpose:** capture untrusted work.

**Receives:**

- P0 intake rules;
- any explicitly supplied P1/P2 project context;
- originating observation/request.

**May decide:**

- only how to record the idea accurately.

**Must not decide:**

- requirements;
- architecture;
- implementation.

**Promotion requirement:** enough identity and provenance exist to begin R1.

### R1 — Research

**Purpose:** establish what is actually true.

**Receives:**

- P0 applicable controls;
- current source-backed originating observation/request and its validated WorkItem classification when `GW-DOC-WORK-ITEM-DOCUMENT-SYSTEM` applies;
- resolved P1 principles relevant to investigation;
- original P2 intent/problem statement where available;
- project authority map;
- relevant repository instructions;
- current repository/runtime evidence.

**May decide:**

- factual findings;
- root cause/producing boundary;
- affected execution path;
- relevant authority;
- whether evidence confirms, contradicts, duplicates or shows prior satisfaction of a claim, and which factual questions remain unresolved. These are **advisory factual findings**, not authority to dismiss a `CHANGE`/`DEFECT`, change its intended work, or choose a terminal lifecycle outcome.

**Must not decide:**

- new product behavior;
- architecture;
- implementation solution;
- whether a human-authored `CHANGE`/`DEFECT` WorkItem should stop, be archived, be skipped or jump to a terminal state. Those are operator decisions, never R1 agent outcomes.

**Produces:**

- validated facts;
- evidence references;
- authority references;
- unresolved factual questions;
- factual R1 assessment for human review, with no Change/Defect dismissal direction.

**Assessment criteria:** factual claims are evidence-backed and consistent with higher authority. Findings inform the human's decision under `GW-DOC-WORK-LIFECYCLE`; an agent's words or completion event cannot settle the WorkItem.

### R2 — Product intent and functional requirements

**Purpose:** close what outcome is required.

R2 assistance structures explicitly supplied human/project intent under P3 and must not invent product behavior. Missing or ambiguous intent is a clarification or finding for the human, not a terminal phase block or forced closure. An empty permanent P2/P3 map alone does not invalidate a legitimate LOCAL requirement under `GW-DOC-WORK-ITEM-DOCUMENT-SYSTEM`. The human directs revision, acceptance, Return or archive under the lifecycle owner; actual context/transport failure belongs to the attempted operation.

**Receives:**

- P0;
- resolved P1 product/system principles;
- existing P2 product authority, including the current source-backed WorkItem intent when it is materially required to define the requested outcome;
- validated R1 facts;
- applicable domain/product constraints.

**May decide:**

- clarification of explicitly supplied work-item product intent within existing authority;
- observable functional behavior;
- acceptance criteria;
- failure behavior;
- negative requirements;
- scope and exclusions.

**Must not decide:**

- technical architecture;
- implementation mechanics;
- lower-level contract shapes.

**Produces:**

- resolved P2 intent references/clarifications;
- P3 functional requirements;
- acceptance and exclusions.

**Assessment criteria:** P3 output and any P2 clarification conform to P0/P1 and validated R1 facts. Compare the request and selected P3 sources with the ledger under `GW-FR-096-LIFECYCLE-AUTHORITY-DISPOSITION`. Propose missing registrations under `GW-DOC-CANONICAL-CONTRACTS` §37.2. Unresolved intent is reported to the human, who directs the phase under `GW-DOC-WORK-LIFECYCLE`. Material originating-intent clarification follows the source-durability rule in §5 and `GW-DOC-WORK-ITEM-DOCUMENT-SYSTEM`. Dialogue alone does not change canonical intent.

### DESIGN — Technical architecture, decisions, and specification

**Purpose:** resolve the correct technical solution before implementation.

Depending on the work, Design may create or amend applicable P4, P5, and P6 authority.

**Receives:**

- P0;
- resolved P1 engineering principles;
- applicable P2 intent;
- accepted P3 requirements;
- current P4 project architecture/technical constraints;
- applicable existing P5 ADRs;
- current P6 canonical contracts/state owners;
- relevant current repository boundaries and R1 evidence.

**May decide:**

- technical architecture within P1-P4 constraints;
- consequential ADR decisions;
- canonical owner;
- data/control flow;
- necessary P6 contract/specification changes;
- required architecture sensors;
- material alternatives.

**Must not decide:**

- different product intent;
- weaker functional requirements;
- unauthorized P1 override;
- implementation work beyond what the resolved design requires.

**Produces:**

- resolved P4/P5/P6 changes for the work item;
- canonical ownership and boundary decisions;
- required validation obligations.

**Assessment criteria:** design conforms to applicable P0-P3 authority and preserves or explicitly updates P4-P6 through valid governance mechanisms.

### PLAN

**Purpose:** define the exact minimum repository transition.

**Receives:**

- P0;
- applicable P1-P6 authority;
- accepted design;
- current repository structure relevant to execution;
- project verification authority;
- minimum-change constraints.

**May decide:**

- task decomposition;
- ordering-only dependencies among independently executable tasks;
- exact expected change surface;
- required deletions/additions/modifications;
- task-specific verification sequence.

**Must not decide:**

- new product requirements;
- new architecture;
- new canonical contracts not already resolved by Design;
- scope expansion.

**Produces:**

- P7 implementation plan;
- execution-task definitions for delegated work under `GW-DOC-CANONICAL-CONTRACTS` §37.4;
- change-surface forecast;
- verification contract.

**Assessment criteria:** every task traces upward, every required outcome traces downward, and no task delegates a material P1-P6 decision to implementation. When review or correction of this package is the whole request, retain the procedure and verification instructions in PLAN without inventing a delivery task. A separate deliverable, including a separate document, requires task coverage. For mixed requests delegate only the requested delivery work.

### R3 — Readiness review

For current R3 instructions select the Readiness sections of `GW-DOC-LIFECYCLE-CONTEXT-V6` and `GW-DOC-WORK-LIFECYCLE-V4`. Resolve pinned template and predecessor references for the artifacts they govern. Present those obligations separately from current reviewer instructions. Preserve their exact identity, evidence and freshness checks. Keep signed execution selection independent. The stage prompt, assigned skills and output contract must agree on the reviewer's authority.

**Purpose:** support the human's readiness decision with the stage's adversarial evidence before final package approval.

**Receives:**

- the full current Work request once on every turn, including initial review, linked corrections and independent reassessment, from the same admitted context and source hash;
- complete relevant P1-P7 authority chain;
- applicable P0 controls;
- current repository evidence needed to test freshness and feasibility;
- compact earlier conformance results and evidence references. Underlying evidence is retrieved only where needed to challenge or validate a material claim.

**May assess:**

- readiness and supporting evidence;
- the owning layer of a reported defect.

**Must not decide:**

- making an upstream decision, directing a transition or writing documents directly. For correctable findings supply the complete proposed replacements and registration required by `GW-DOC-CANONICAL-CONTRACTS` §11.2, including affected dependents. Report unresolved decisions and material outside this authority even when no edit is possible.

**Produces:** one complete assessment under `GW-DOC-SPECIFICATION-STANDARD` S12. Use the current conversation and selected revision to add, remove, combine or clarify findings. Regenerate the entire proposed set when the assessment changes, withdrawing obsolete corrections even for shared targets. If any finding lacks a complete correction, explain what is needed before the set can be accepted. Never silently omit a finding. An explanation or required question alone preserves the assessment. Never infer consent from chat.

For independent reassessment resolve the newly settled package and current governing decisions afresh. Start a clean reviewer session without the prior transcript or conclusions. Preserve prior attempts for human inspection. Keep unresolved concerns visible to the operator until a complete fresh review supersedes the prior assessment. `GW-DOC-WORK-LIFECYCLE` owns progression.

**Assessment criteria:** apply `GW-FR-098-READINESS-AUTHORITY-TOPOLOGY-REVIEW` before a clear assessment and on reassessment. Establish the requested output, permitted effects and exclusions first. Compare R1, R2, DESIGN and PLAN with the request. Trace objectives, paths, commands and decisions to specific obligations. Cite the first unsupported passage and include corrections to its affected dependents in the same revision. Prior drafts, chat and procedural instructions grant no additional authority.

Independently repeat the R2 applicability review, including omitted requirements. Check coverage under `GW-DOC-CANONICAL-CONTRACTS` §37.4, then evaluate what each check observes and when its evidence is due. For a procedure, assess prerequisites, sequence, expected results, failure handling and verification instructions without requesting access or results for operations merely described. For delegated work require feasible authorized proof and decisions due before execution under §§38.1 and 40. Results remain due at their owning stage. After an external prerequisite changes, refresh the affected R3 inputs and reassess without reusing prior consent. A change to source intent returns to its owner. `GW-DOC-WORK-LIFECYCLE` governs progression.

### IMPLEMENT

**Purpose:** realize one signed P7 execution task.

**Receives:**

- exact signed task;
- applicable P0 controls;
- applicable resolved P1 engineering constraints;
- P3 acceptance criteria necessary to interpret completion;
- P4 architecture constraints;
- P5 ADR constraints;
- P6 canonical contracts/specification;
- scope/exclusions;
- repository baseline;
- declared semantic responsibility and effect boundaries with applicable validation obligations;
- expected change surface;
- required validation.

P2 context is included only where materially necessary to interpret the approved task.

Execution context is selected from the verified signed Approval closure and immutable baseline manifest, never the live tree or current catalog. Retain signed lifecycle and other common material, exact inherited and mandatory Order authority, stage declarations and their transitive dependencies, applicable project governance, and the selected task's authority, concern and gate material. Prove complete baseline pattern membership and distinct source origins; omit only material attributable exclusively to other signed tasks. R3 remains the approval root, not a routine prompt member. Bind the ordered source-aware selected projection and immutable task (including exact QA trigger/event identity where applicable) into the context hash; render that same projection. The complete signed closure remains the protection and verification boundary. Exact signed V4 and V5 runtime pins select this execution projection with their respective mandatory authority versions; retained pins cannot be silently upgraded.

**May decide:**

- local implementation mechanics within the signed design and semantic scope;
- the minimal same-layer physical decomposition required to preserve an already-resolved responsibility/effect boundary, provided it preserves canonical semantic ownership, public contracts, state meaning, dependency direction and authorized behavior. No source registration, module-count target or source-topology sensor applies; correctness is established by dependency direction, canonical ownership and independent review.

Architecture-preserving decomposition may add or move files within signed scope. Evidence requiring a new semantic owner, public contract, state model, effect boundary, dependency direction, dependency, validation contract or behavior outside that scope is reported for human handback under `GW-DOC-WORK-LIFECYCLE`. IMPLEMENT must not preserve nominal file scope by accumulating another responsibility in an existing module.

**Must not decide:**

- product behavior;
- requirements;
- architecture;
- ADRs;
- canonical contract meaning;
- scope;
- validation requirements.

During implementation, P7-defined checkpoints run applicable mechanical compilation, dependency and contract checks before the next architecture-affecting step. Failure permits correction within the resolved design. A required P1-P6 semantic decision pauses delivery for human handback under `GW-DOC-WORK-LIFECYCLE`. Checkpoint results do not replace coordinator-owned V3/V5/V7 evidence.

**Produces:**

- candidate P8 implementation;
- implementation observations.

**Promotion requirement:** candidate passes the applicable V2-V7 validation path.

### TEST / MECHANICAL VALIDATION

**Purpose:** mechanically prove defined propositions.

**Receives only the authority needed by the specific validation gate.**

Examples:

- functional validation -> P3 acceptance + relevant P6 contract;
- mechanical validation proposition -> P1/P4/P5 rule plus the applicable resolved verification binding;
- contract/state validation -> P6;
- task regression -> P7;
- anti-bloat validation -> P1 minimum-change rule + P7 forecast + actual diff.

A mechanical validator does not need unrelated product or architecture narrative. Its context includes `GW-DOC-VALIDATION-STANDARD` for test design and `GW-DOC-AGENT-OPERATING-RULES` for Order repository agent permission and execution.

### INDEPENDENT REVIEW

**Purpose:** independently evaluate semantic completion and compliance.

**Receives:**

- signed task;
- applicable resolved higher authority;
- current candidate diff/state;
- mechanical evidence.

Builder reasoning is not authoritative input. Builder reports may be available only as supplemental forensic evidence. Independent review explicitly evaluates module cohesion/decomposition and fails a candidate whose changed orchestration/boundary module has accumulated another architectural responsibility, regardless of file-count or LOC arguments.

**Produces:**

- PASS;
- FAIL_REPAIRABLE;
- BLOCKED_SPEC_OR_DESIGN;
- with findings and evidence.

### QA — independent candidate verification

QA (AWAITING_ACCEPTANCE) is automatic exact-package settlement, not a STAGE turn or another Approval. Independent verification owns signed criterion proof and any entitled bounded correction; the coordinator alone settles verified completion or an actual hold under GW-DOC-CANONICAL-CONTRACTS §38. Material upstream changes require fresh readiness/sign-off. Preserve historical human decisions; no routine final acceptance or delivery.

### AUDIT

**Purpose:** prove existing implementation upward against the pyramid.

**Receives:**

- P8 implementation/evidence for the audited scope;
- applicable resolved P1-P7 authority for that scope;
- compact conformance results plus current sensors/evidence references, with underlying evidence retrieved where required.

Audit traverses the pyramid in reverse:

```text
P8 -> proves P7
P7 -> conforms to P6
P6 -> conforms to P5
P5 -> conforms to P4
P4 -> realizes P3
P3 -> realizes P2
all -> obey P1/P0
```

Audit findings return to the exact owning layer rather than being converted automatically into implementation tasks.

## 7. Continuous pyramid conformance

From R2 through PLAN compare the proposed output with the current request and exclusions. For Defect include expected behavior and behavior to preserve. In the existing rationale or review authority section account for each requested output and trace each task back to a requested effect. R3 independently repeats both comparisons before asking for input or offering findings or clearance. Report omitted delivery and unsupported work even when all declared references resolve. Order checks the source, citations and declared references under `GW-DOC-CANONICAL-CONTRACTS` §§11.1 and 37.4.

Ask only for a fact, evidence or governing choice needed now. Explain what it blocks. A prerequisite of requested execution must identify its responsible task. Permission to perform an operation merely described in a document is outside scope even when phrased as a decision. If the request is clear, report the conflicting draft for correction. If intent is unclear, ask for the missing distinction. The reviewer judges this from the request and proposed effects.

The selected stage Run resolves applicable higher authority, assesses the artifact and records findings. These findings inform the human's phase decision; they are not a promotion gate. Signed execution separately enforces the approved task and its validation obligations.

A lower stage may become more specific. It may not silently weaken an obligation inherited from above.

Preapproval conformance is review evidence for the human; no fresh AI conformance Run or independent R3 model verdict is a phase prerequisite. Under `GW-DOC-CANONICAL-CONTRACTS` §11.2 the coordinator may emit `CONFORMANCE_PASSED` for a repaired owning stage from a human repair receipt and exact postimage hash without a provider turn; this remains review evidence for the human, not a phase gate, and waives no independent review or final sign-off. Independent post-implementation V4 verification remains mandatory within signed automated delivery under `GW-DOC-VALIDATION-STANDARD`.

Stage prompts expose the applicable assessment questions and unresolved input to the human. R2 assesses canonical P3 ownership, scope and acceptance semantics. DESIGN assesses functional traceability. PLAN checks coverage and the authority and completeness of any delegated tasks. R3 independently challenges scope, coverage, proof and evidence timing in that order. These content obligations do not grant a model phase authority. Exact artifact publication and immutable evidence follow `GW-DOC-CANONICAL-CONTRACTS`.

### GW-FR-097-STAGE-CONFORMANCE-OUTPUT-CLOSURE
<!-- order-requirement:GW-FR-097-STAGE-CONFORMANCE-OUTPUT-CLOSURE -->

**Required behavior:** the selected phase's stage Run consumes exact current source/material and reports findings without phase authority. Human acceptance consumes the exact reviewed output identity under `GW-DOC-WORK-LIFECYCLE` and the command/receipt law in `GW-DOC-CANONICAL-CONTRACTS`.

**Acceptance criterion:** model output, an old artifact/consent or restart cannot advance, return or semantically block authoring. Exact target WorkItem/role/revision identity, canonical bytes and effect custody protect human mutation; project file paths remain necessary only for their independent Git-owned authority. Requirements completeness and assessment findings remain visible to the human; final execution approval independently requires a current, structurally executable signed task package.

**Failure/negative behavior:** no model event or conformance result substitutes for the current WorkItem-owned human command. Technical admission failure cannot be represented as a fabricated human phase decision.

## 8. Monotonic obligation propagation

Once an obligation becomes applicable, it persists into every lower layer until it is explicitly superseded by valid higher-layer authority.

Example:

```text
P1 strict typing
    -> P4 typed application boundaries
    -> P6 canonical typed contract
    -> P7 implementation task
    -> P8 typed implementation
```

P6 cannot drop the obligation because typing is inconvenient.

P8 cannot claim behavior tests compensate for violating it.

This is constraint propagation through the SDLC.

## 9. Artifact conformance evidence

A document must not become "compliant" because it labels itself compliant.

Conformance is evidence associated with an exact artifact revision.

Conceptually:

```text
artifact revision/hash
+ resolved authority snapshot
+ stage conformance policy
+ mechanical evidence
+ semantic review evidence where required
= conformance result
```

If the artifact changes materially, its prior conformance result is stale.

If material higher authority changes, dependent conformance results are stale.

The exact persisted representation is owned by [GW-DOC-CANONICAL-CONTRACTS](../contracts/canonical-contracts.md): coordinator-owned conformance RunEvents plus explicit ArtifactRef dependency edges. Order does not create a duplicate conformance domain model.

## 10. Downstream handoff rule

A stage artifact should expose enough explicit information for downstream resolution without reproducing upstream authority.

At minimum it carries or references:

- its own stable identity;
- upstream authority identities;
- scope/exclusions it owns;
- downstream obligations created by its decisions;
- relevant validation obligations;
- unresolved non-blocking observations, if any.

Order follows those references to resolve the next stage's context from canonical sources.

## 11. Context freshness

Before each stage invocation, Order verifies that material referenced authority has not changed in a way that invalidates the upstream conformance result.

Freshness rules depend on lifecycle position:

- pre-sign-off material is marked stale for human review without selecting a phase;
- signed execution work becomes APPROVAL_STALE when material signed authority changes;
- current repository/runtime evidence used by R1, R3, implementation preflight, or audit must be refreshed according to the stage's evidence needs.

Current material comparison uses the source-aware semantic identity and freshness law in `GW-DOC-CANONICAL-CONTRACTS` §5–6. Origin, selected ref, owner version, source path, full byte hash and applicable ranges participate in Order material freshness; unrelated Order commit changes alone do not. Material differences invalidate affected evidence and pause signed delivery under the lifecycle owner. Historical Approval and terminal provenance remain immutable.

A stale context is never silently used because it is cheaper.

## 12. Prompt assembly rule

The prompt is the final rendering of the resolved lifecycle context, not the source of governance.

Prompt assembly must preserve:

- authority identity and precedence;
- stage objective;
- allowed decisions;
- prohibited decisions;
- scope/exclusions;
- selected canonical source content;
- required output;
- required stop conditions.

Prompt wording may evolve without changing the underlying stage context/conformance semantics.

## 13. No context-derived authority

Agent summaries, prompt projections, conversation history, previous model conclusions, and generated context bundles are not higher-order authority merely because they are convenient.

If a context projection conflicts with its canonical source, the canonical source wins and the projection is invalid.

## 14. Implementation consequence

Order implementation therefore needs one deterministic context-resolution path shared by all agentic stages.

That path takes:

- lifecycle stage;
- work item;
- resolved engineering concerns;
- resolved authority map;
- canonical artifact references;
- current project/repository evidence where stage-appropriate;

and produces the minimum sufficient execution context according to the stage policy above.

The stage-specific policy is data/pure decision logic in Order's functional core. Reading files, repository state, Span, OpenCode, and other external systems remains in the imperative shell.

No per-agent hand-built context pipeline should become a second governance mechanism.
