# Project governance integration

**Status:** Binding design standard
**Canonical concern ID:** `GW-DOC-PROJECT-GOVERNANCE-INTEGRATION`  
**Versioned concern ID:** `GW-DOC-PROJECT-GOVERNANCE-INTEGRATION-V2`  

## 1. Principle

Order supplies the governance structure and default rules. The adopting project supplies its product intent, functional requirements, project-specific technical authority, decisions, contracts, and implementation constraints.

Those authorities are resolved through [GW-DOC-SYSTEMS-GOVERNANCE-PYRAMID-V1](../governance/systems-governance.md).

A project does not need to replace its existing documentation hierarchy. It maps existing authoritative artifacts into the appropriate pyramid layers.

When `GW-P1-DOC-CANONICALITY` is inherited, each governed project concern has one canonical document owner and project-owned stable/versioned concern identifiers in `refs`; Order context, plans and downstream documents reference those identifiers rather than copying the concern's normative semantics. Existing project identifier conventions may be used when they satisfy the uniqueness/version law.

Where the project is silent and Order defines a default, the Order default applies.

Where the project explicitly supplies a valid project rule at a defaultable layer, that rule replaces or extends the default.

Order never invents missing user/product behavior.

## 2. Governance kernel versus project-customizable defaults

Two categories must not be confused.

### Order governance kernel

P0 lifecycle-integrity rules are part of using Order itself and are not project architecture preferences.

Examples include:

- explicit authorization before execution;
- traceability;
- no agent scope self-expansion;
- independent validation;
- bounded remediation;
- evidence before completion.

### Inheritable project defaults

Order provides defaults for project engineering governance at P1 and for the structure/quality of downstream artifacts.

The defaultable engineering constitution is the `GW-P1-*` rule set owned by `GW-DOC-SYSTEMS-GOVERNANCE-PYRAMID-V1`; this document does not restate those rule semantics.

A project may explicitly replace or extend defaultable rules through the pyramid override mechanism defined by that owner.

## 3. Project governance inputs

An integration resolves the applicable project material for P1-P8, including as applicable:

- product/system principles;
- user/product intent;
- functional requirements;
- technical/non-functional requirements;
- project architecture;
- repository instruction entrypoints such as `AGENTS.md`;
- ADRs/architecture decisions;
- canonical contracts/specifications;
- canonical state/type ownership rules;
- security and operational constraints;
- test/verification rules;
- generated-file rules;
- environment constraints;
- prohibited operations;
- implementation plans.

The project remains authoritative for the project-specific content it explicitly owns.

Order remains authoritative for its P0 kernel and inherited defaults where no project override exists.

## 4. Resolved authority ordering

The default authority order is the systems pyramid:

```text
P0 Order governance kernel
P1 system/project first principles
P2 user/product intent
P3 functional requirements
P4 technical requirements + project architecture
P5 ADRs
P6 canonical contracts + specifications
P7 implementation plans + execution tasks
P8 implementation + evidence
```

Within a layer, a project may define precedence between its own artifacts.

A lower layer cannot override a higher layer merely by contradiction.

When two applicable project authorities at the same layer conflict and project precedence does not resolve the conflict:

```text
CONTRADICTORY_AUTHORITY
        |
        v
      BLOCKED
```

The implementation worker is not asked to choose which authority "seems right."

## 5. Defaults, extensions and overrides

Order resolves each defaultable rule as follows:

1. apply the explicit project rule if a valid override exists;
2. otherwise retain the Order default;
3. apply compatible project extensions in addition to the resolved rule;
4. never infer an override from contradictory implementation.

An explicit override records:

- layer;
- inherited default;
- replacement;
- rationale;
- scope;
- consequences;
- required validation.

If the override changes architectural meaning for already approved work, approval becomes stale.

## 6. Governance snapshot at sign-off

The approved package records the exact resolved authority material to implementation:

- applicable P1 principles/defaults/overrides;
- P2/P3 required outcome;
- P4 technical architecture/requirements;
- applicable P5 ADRs;
- P6 contracts/specification;
- P7 plan/task definitions.

Material artifacts are content-hashed or revision-pinned according to the artifact identity policy.

At preflight, a material authority change causes `APPROVAL_STALE` unless the resolved policy proves the change immaterial to the approved work.

## 7. Architecture compliance

R1, R2, Design, Plan, R3, and execution validation have distinct responsibilities:

- **R1:** resolve applicable pyramid authority and current execution path;
- **R2:** establish P3 functional requirements from explicit P2/P1 authority and validated R1 facts without inventing missing product intent;
- **Design:** choose a solution that conforms to P1-P6;
- **Plan:** enumerate the P7 repository transition and validation;
- **R3:** prove the authority chain is closed and no material interpretation remains for implementation;
- **Execution validation:** prove the actual P8 candidate conforms to the resolved P1-P7 authority.

Architecture review is therefore not deferred until after code exists.

## 8. Project verification authority

The approved execution task identifies logical gates.

The project integration resolves those gates to exact authoritative commands/environment.

Example:

```text
task requires: backend-focused-regression
project resolves: exact cluster/container command
Order executes: exact resolved command
```

Order may not substitute a local or cheaper command when the project requires a different environment.

Repository-owned scripts/configuration/lockfiles that materially define a verification binding are included as material references in the project integration and therefore participate in approval freshness.

## 9. Fitness functions and sensors

Where a resolved governance rule is mechanically testable, the project integration identifies the authoritative sensor. In v1, inherited/default P1 rules bind those sensors through `pontivus-order.toml [governance.fitness]`; override/extension `gates` are additive. A sensor proves only its mechanically checkable propositions and never removes required semantic review.

Examples:

- architecture dependency test;
- forbidden-import scan;
- strict type check;
- pure-core side-effect check;
- contract/schema validation;
- generated-file mutation check.

Order executes required sensors during validation.

Where no mechanical sensor can establish compliance, R3 and the independent execution reviewer explicitly evaluate the rule.

## 10. Governance failure behavior

A candidate that passes behavior tests but violates a higher pyramid layer fails.

A candidate that follows an outdated plan but conflicts with current signed higher authority fails.

A candidate requiring a new P1-P6 decision is not repaired autonomously; it returns to the appropriate upstream stage.

## 11. Minimal project integration

Order should require the smallest integration needed to resolve:

- pyramid authority;
- default overrides/extensions;
- verification authority;
- workspace/execution policy.

It must not require a project to duplicate authoritative content into a Order-specific document.

The project integration is an authority map, not a second architecture repository.

v1 materializes this integration as project-root `pontivus-order.toml`. Its integration role is defined here and in [GW-DOC-TECHNICAL-ARCHITECTURE](../architecture/technical-architecture.md); its exact P6 grammar is owned by [GW-DOC-CANONICAL-CONTRACTS](../contracts/canonical-contracts.md). It stores authority source patterns, explicit same-layer precedence, override/extension references, direct P1 fitness-gate bindings and verification bindings only; it must not duplicate project semantic authority.

Order resolves productive Project identity only through the installation's `OrderConfig.repositoryRoots` and each exact connected root's validated current `pontivus-order.toml` manifest, as governed by canonical Settings and P6 contracts. A source checkout, reference repository or bundled example manifest does **not** register a Project in another user's installation; no built-in, internal or implicit `order` Project exists. The manifest's literal `projectId` becomes an effective Project identity only when that exact repository is connected and READY. Order uses the registered Project's manifest as input to [GW-DOC-LIFECYCLE-CONTEXT](lifecycle-context.md), without copying project semantics into an Order-owned duplicate.

The registered Project's manifest may define concern IDs, deterministic path/surface mappings, concern-specific authority references and required logical gates. **All editable productive workflow settings are scoped to that exact registered Project**: its effective default/provider model, assignment-specific model choices, prompt/method content and skill selection. Shared packaged workflow templates and the reusable skill/prompt library are definitions, not configuration of an implicit Project; editing one Project must not alter another Project's effective settings. An explicit Project selection is required before a settings write or new Run binds an effective method/model. A saved Project configuration is fenced by **both** the exact manifest ProjectId and the connected canonical repository root; an unrelated repository that later reuses the ProjectId cannot activate those saved settings without explicit re-adoption. The root is identity evidence, not a second Project registry. Concern-scoped methods additionally require a real resolved manifest concern; concerns are optional for Project-level configuration. No fabricated/internal `order` Project, cross-Project inheritance, implicit cloned settings, globally effective operator assignment edit, automatic legacy adoption or silent model fallback is permitted. The reusable framework's unedited baseline may be resolved for any registered READY Project, but Project-specific overrides and a confirmed Project default model alone determine the effective configurable method.

## 12. Reference integration boundary

Reference projects classify their existing repository rules, ADRs, canonical contracts, architecture rules and verification environment into the governance pyramid rather than copying them into Order.

A project may therefore use Order defaults where it is silent and preserve stricter project-specific rules where they already exist. No consumer repository becomes Order authority merely by serving as an integration example.

## 13. Productive provider authority boundary

### GW-FR-099-PRODUCTIVE-PROVIDER-WORKSPACE-CONTAINMENT
<!-- order-requirement:GW-FR-099-PRODUCTIVE-PROVIDER-WORKSPACE-CONTAINMENT -->

**Required behavior:** every productive OpenCode Run operates inside a deterministic Order-admitted provider workspace whose internal file population is limited to project material for that Run; ambient ignored dependency/build/cache/install material from the user's physical repository must not become provider-visible merely because it exists below the repository root.

**Acceptance criterion:** adding an ignored directory containing arbitrary files and nested AGENTS.md beneath the user's repository does not change the provider-visible project file set, resolved instruction set, context hash, productive prompt or successful outcome of a Run whose actual project material is unchanged.

**Failure/negative behavior:** Order must not solve this requirement by hard-coding node_modules, .venv, dist, target, vendor or another ecosystem-specific directory list. The boundary is repository/project material, not a package-manager blacklist.

### GW-FR-100-COMPLETE-REPOSITORY-INSTRUCTION-CLOSURE
<!-- order-requirement:GW-FR-100-COMPLETE-REPOSITORY-INSTRUCTION-CLOSURE -->

**Required behavior:** before productive provider admission, every AGENTS.md that can be activated by an internal provider read in the admitted workspace is known to Order and resolves through the canonical P1 authority mechanism with exact bytes.

**Acceptance criterion:** for a provider-admitted workspace, every regular AGENTS.md present anywhere in that workspace is represented by current resolved P1 material; a missing, extra, stale, ambiguous, symlinked or otherwise unresolved instruction file blocks productive provider admission before the provider session is used.

**Failure/negative behavior:** Order must not silently ignore a provider-visible project AGENTS.md, treat filesystem proximity/order as authority precedence, auto-promote an instruction file into P1, or accept an instruction merely because OpenCode would have loaded it.

### GW-FR-101-PRODUCTIVE-OPENCODE-PATH-CONSISTENCY
<!-- order-requirement:GW-FR-101-PRODUCTIVE-OPENCODE-PATH-CONSISTENCY -->

**Required behavior:** the same workspace/instruction admission law applies to every productive OpenCode role: Research, Requirements, Solution design, Implementation plan and Readiness review STAGE Runs, plus Builder, Reviewer and Remediator execution Runs.

**Acceptance criterion:** no productive role has a weaker instruction boundary, alternate repository scan, role-local exception or untested provider-start path. Format repair remains deny-all and cannot acquire repository tools. OpenCode account/model control remains non-productive and does not inherit project repository instructions.

**Failure/negative behavior:** passing the Research path alone is insufficient certification.

### GW-FR-102-FAILURE-ORIGIN-CLASSIFICATION
<!-- order-requirement:GW-FR-102-FAILURE-ORIGIN-CLASSIFICATION -->

**Required behavior:** Order classifies a failure according to the boundary that actually failed.

At minimum:

- repository/workspace materialization, repository-instruction closure and canonical-authority admission failures are PRECONDITION_FAILED;
- unavailable or invalid required local runtime/provider configuration that prevents productive provider admission is ENVIRONMENT_BLOCKED where the existing classification contract applies;
- PROVIDER_FAILURE is reserved for an OpenCode provider/process/session/turn failure after Order has successfully completed its own deterministic productive-invocation admission for that action.

**Acceptance criterion:** a nested unresolved project AGENTS.md produces an actionable repository/governance precondition failure; an ignored dependency AGENTS.md does not produce any failure; a real admitted OpenCode transport/session/turn failure remains PROVIDER_FAILURE and follows the existing bounded operational retry policy.

**Failure/negative behavior:** an exception thrown by a function located in opencode.ts is not sufficient evidence that the provider failed.

### GW-FR-103-OPENCODE-INTEGRATION-CERTIFICATION-COVERAGE
<!-- order-requirement:GW-FR-103-OPENCODE-INTEGRATION-CERTIFICATION-COVERAGE -->

**Required behavior:** the productive OpenCode boundary preserves the admitted installed-workspace permissions and instruction isolation for every productive role.

**Acceptance criterion:** every productive role uses the shared admission boundary and retains its declared permissions and instruction isolation. Evidence is assessed under `GW-DOC-VALIDATION-STANDARD`.

**Failure/negative behavior:** a minimal fixture or a passing check must not be reported as proof of installed-workspace behavior it did not exercise.

### GW-FR-104-STAGE-WORKSPACE-FRESHNESS
<!-- order-requirement:GW-FR-104-STAGE-WORKSPACE-FRESHNESS -->

**Required behavior:** an interactive STAGE provider session is bound to the exact admitted repository snapshot and resolved canonical context from which it started.

**Acceptance criterion:** a subsequent productive turn may continue the same provider session only while the current source/context and provider-workspace material identity still match the admitted snapshot. Material repository drift requires normal re-resolution/retry rather than letting the old provider session inspect a different repository state. Changes only to excluded ambient ignored material do not invalidate the admitted project snapshot.

**Failure/negative behavior:** Order must not keep a provider conversation alive while silently changing the internal repository bytes or instruction set beneath that session.


### GW-FR-105-PRODUCTIVE-MODEL-CONTEXT-AUTHORITY-CLOSURE
<!-- order-requirement:GW-FR-105-PRODUCTIVE-MODEL-CONTEXT-AUTHORITY-CLOSURE -->

**Required behavior:** before productive inference, Order can classify every semantic/capability source that may influence the agent as either:

1. **Order-governed authority/context** — exact material selected and admitted by Order; or
2. **explicitly trusted integration context** — provider-native material contributed by a selected OpenCode account or another explicitly configured productive integration.

No third category of ambient host/user/project OpenCode state is permitted.

The closure covers, at minimum:

- repository/read-triggered `AGENTS.md`;
- Order role/prompt instructions and resolved lifecycle/canonical context;
- configured reference roots;
- Order-owned Run-specific OpenCode configuration;
- the selected OpenCode Console account's Library instructions/skills and remote integration configuration;
- explicitly configured MCP servers and their provider-native instructions;
- API-managed session instruction entries.

**Acceptance criterion:** a productive Run can identify the exact Order-governed repository/context inputs and the identities of every trusted external integration allowed to contribute semantic context/capability. The selected Console account may contribute its native Library and remote MCP semantics without Order duplicating those bytes. Unknown global/project OpenCode configuration, unselected accounts/integrations or host-user skill/instruction directories cannot contribute.

**Authority rule:** trusted integration instructions are operational context, not canonical Order/project authority. They cannot override P1-P7 authority, expand a signed change surface, mutate `AGENTS.md`, bypass session permissions, adopt canonical artifacts, or satisfy validation/signoff on their own.

**Failure/negative behavior:** Order must not describe trusted external semantics as reproducible canonical authority, inherit arbitrary host OpenCode configuration, or require byte-for-byte replication of provider-native integration context as a precondition for productive work.
