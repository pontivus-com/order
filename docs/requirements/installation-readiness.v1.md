# Installation readiness and configuration continuity

**Status:** Binding functional design  
**Canonical concern ID:** `GW-DOC-INSTALLATION-READINESS`  
**Versioned concern ID:** `GW-DOC-INSTALLATION-READINESS-V1`  
**Pyramid layer:** P3 functional requirements

## 1. Purpose

This document owns the functional behavior for **installation readiness, upgrade continuity and recoverable configuration**.

It defines what Order must preserve, migrate, prompt for and expose when an installation is created or updated. It does not own credential storage mechanics, filesystem layouts, daemon process topology, HTTP contracts or migration implementation. Those remain downstream concerns.

The design objective is:

> An install or upgrade must preserve valid productive state when it can be proven, surface unresolved state explicitly when it cannot, and never make the operator rediscover missing configuration through a failed workflow.

This concern covers:

- OpenCode saved-account continuity;
- target-repository configuration continuity;
- repository-native WorkItem/lifecycle-document migration continuity;
- first-run and post-upgrade readiness;
- recovery when required configuration is missing or ambiguous.

## 2. Productive installation readiness

Fresh-install completion and post-install productive readiness are related but not interchangeable boundaries.

For a **fresh installation**, successful installer completion requires the guided productive-bootstrap conditions owned by `GW-FR-007-GUIDED-PRODUCTIVE-BOOTSTRAP`. The installer must not report success while mandatory initial repository, provider/model, required OpenCode-account or daemon setup remains outstanding.

For an **already-installed system**, productive readiness may later become incomplete because configuration is removed, credentials become unavailable, an update exposes unresolved configuration, or another recoverable condition occurs. That condition does not make the application uninstalled; it blocks only the productive behavior that depends on the missing readiness and routes the operator to the canonical recovery surface.

Productive readiness requires, at minimum:

1. at least one valid configured target repository;
2. a valid model/provider selection explicitly configured for the initial registered READY Project, not an installation-global default;
3. when the selected productive model requires an authenticated OpenCode account, at least one usable saved OpenCode account in Order's private OpenCode namespace;
4. the selected OpenCode account/integration and exact provider pin must satisfy the trusted-integration/admission contract in `GW-DOC-OPENCODE-INTEGRATION-V1`;
5. repository-local project/WorkItem configuration required by the selected target repository to be valid or to have an explicit recovery path.

When available installation evidence cannot distinguish a prior completed installation from an interrupted first run, do not assume update eligibility. The installer may ask the operator to explicitly confirm that installation admission for the identified deployment previously completed (ordinary successful installation/update or an explicit committed-but-finalization-incomplete result); this is an installation-history decision, not confirmation of current readiness or of cleanup completion. Only a complete identified deployment plus an affirmative answer permits established-system recovery. A negative, unknown or blank answer takes the fresh/unproven admission path, retaining still-valid existing choices; cancellation or unavailable interactive input stops before mutation. Partial installation residue alone never qualifies; when an interrupted update needs restoration of its prior deployment, expose the existing retained recovery material and require explicit resolution rather than guessing or deleting it. No automatic re-authentication or re-entry of proven valid choices is required merely to resolve historical ambiguity.

Readiness is derived from canonical configuration and integration state. It is not a second lifecycle state and need not be persisted as an independent status value.

After installation, a missing readiness condition blocks only the productive behavior that requires it. The workbench remains available so the operator can complete or recover configuration.

## 3. Installation and upgrade continuity policy

Order follows **preserve first, prompt second**.

On install/update:

1. valid current configuration is retained;
2. the installer alone converts supported predecessor installation and configuration formats under its exclusive custody. Unattributed global model, workflow and reference choices require explicit adoption for an exact registered Project/root.
3. repository-native WorkItem/lifecycle documents are retained or migrated according to their canonical document owner;
4. existing OpenCode saved-account state is retained when it already resides in the installation-owned private OpenCode namespace being preserved/migrated;
5. configuration that cannot be proven or mapped safely is not guessed.

Order must not silently reset productive repository/model/account choices during an update.

An upgrade may require operator input only for a concern that cannot be resolved deterministically from existing valid state.

## 4. OpenCode account continuity

OpenCode remains the credential owner under `GW-DOC-OPENCODE-INTEGRATION-V1`.

Order therefore distinguishes two upgrade cases.

### 4.1 Retainable account state

If the previous productive installation already owns the private OpenCode namespace that is being retained or moved into the current Order state root, the saved accounts in that namespace are part of installation continuity.

The update must preserve them as OpenCode-owned credential state. The user must not be required to authenticate again merely because Order itself was upgraded.

### 4.2 Non-retainable or absent account state

If the current Order private OpenCode namespace contains no usable saved account, Order must not copy credential secrets from an ambient/global OpenCode installation, another application namespace or an unknown predecessor store merely to make the UI appear configured.

For a fresh installation whose selected productive model requires an authenticated OpenCode account, the guided installer remains in setup and **must not report successful installation** until a usable account exists.

For an already-installed system, including a supported update/recovery case where no usable account can be retained or deterministically restored:

- Order may enter a clear **OpenCode account required** recovery condition;
- the normal workbench immediately exposes the Add OpenCode account flow;
- productive OpenCode-backed Runs are blocked until a usable account exists;
- the blocker explains the required recovery action in ordinary language.

The operator must not discover this state through an internal daemon error or a provider failure after starting work.

## 5. Repository configuration continuity

Configured target repositories are productive installation state.

On an update from a supported prior configuration:

- exact repository roots that still satisfy the current repository contract are retained;
- supported predecessor roots are converted to current exact repository roots where that conversion is deterministic;
- repository-local project manifests and WorkItem documentation remain authoritative;
- existing current repository selection/default context is retained where it is still valid.

If a predecessor repository root is ambiguous under the current exact-repository contract, Order must ask the operator to resolve it rather than choosing by filesystem search or path proximity.

A fresh installation that points to a repository containing valid Order project/WorkItem documentation must rediscover that repository-owned state without requiring re-entry of WorkItems.

## 6. Repository-native document continuity

Repository-owned WorkItem and lifecycle Markdown must survive installation migration independently of installation-local projection state.

Where a supported older Order version stored governed WorkItem/lifecycle documentation outside the current project-local layout, the update must provide one bounded migration into the current deterministic repository-owned layout.

Migration must:

- preserve canonical WorkItem identity;
- preserve human-authored source/lifecycle content;
- avoid inventing Run, approval, sign-off or execution history;
- avoid creating a second productive document location;
- retain sufficient rollback/recovery evidence until installation succeeds.

Report ambiguous project mappings without assignment. For format changes apply `GW-DOC-TECHNICAL-ARCHITECTURE` §7 separately from layout relocation. Preview affected WorkItems without writing. Resolve pending writes before conversion. Preserve recoverable originals and verify identity, bytes and authority references.

On interruption resume from verified inputs or restore the saved originals without overwriting intervening changes. Repeating a completed conversion must have no effect. Block activation on ambiguity, failed current validation or incomplete reconciliation and report the affected WorkItem and recovery action. Confirm discovery against the converted repositories with the converter absent.

## 7. Installation Settings and Project configuration

Order has two distinct configuration destinations in one application shell. **Installation Settings** owns connected repositories and document-root management, OpenCode accounts/provider capability, reusable Skill library definitions and application diagnostics. **Project configuration** owns each registered Project's productive default model, workflow assignment models/prompts/skill references/content and STAGE external-reference grants. Both use the existing Project registry and versioned configuration owners under GW-DOC-CANONICAL-CONTRACTS §35.12: there is no second database, registry, writer or global productive model.

The toolbar's registered Project context offers **Configure Project**, including when only one Project exists. The application route supplies one ProjectId, revalidated against its current registered READY state and canonical Git root before editable values are presented and again on Save. The Project is not a selector inside an editor. Routes support direct links, refresh and browser Back/Forward. Switching Projects from Project configuration retains the current configuration sub-area after the ordinary dirty/pending navigation guard allows departure; switching from a selected WorkItem instead returns to the selected Project's queue without retargeting that WorkItem. No additional persistent application toolbar, sidebar or WorkItem lifecycle rail is authorized.

ATTENTION/disconnected Project configuration is inspectable for recovery but not newly productive; an unregistered Project or reused ProjectId at a different root is never substituted, and zero READY Projects shows an explicit registration/readiness blocker. First-install/recovery links take repository/account concerns to Installation Settings and effective model/workflow/reference concerns to the affected Project destination without creating a separate wizard/editor. The same canonical state governs these links, Run readiness and admission.

### 7.1 Configuration information architecture

- **Installation Settings:** Repositories, OpenCode accounts and provider/model catalog, Skill library, on-demand diagnostics. No productive Models, Workflows or Project References editor is exposed here.
- **Project configuration:** Models (that Project's explicit default), Workflows (existing category/stage/role/QA methods and assignments), References (that Project's STAGE external directory grants). The selected Project's identity/readiness is visible at this destination, not chosen again inside each form.
- **Save custody:** Project models/workflows use the existing instruction-Settings expected-SHA writer; Project STAGE references use the existing OrderConfig expected-SHA writer. They remain separate mutation concerns, not a cross-file atomic Save. Skill library creation/adoption never assigns a skill to a Project.
- **UI grammar:** Each destination reuses the Workbench configuration layout and Form, owns one current Save/Cancel/dirty/pending/feedback region and responds to the existing navigation/focus guard. Shared technical diagnostics have one Installation Settings inspection owner, not duplicate Project panels.

Global account, Settings and theme utilities remain in the compact application toolbar. Queue and WorkItem surfaces may navigate to the current Project's configuration but do not edit it in place.

### 7.2 Connected repositories

Each connected repository entry shows, in ordinary operator language:

- project identity/name;
- readiness/attention state;
- the exact connected Git repository root as secondary technical detail;
- the resolved repository-owned WorkItem documentation root;
- whether it is the current queue/creation context;
- actions appropriate to that repository's state.

A repository is connected only when Order has validated an exact Git top-level root and its manifest against OrderConfig.repositoryRoots. An unconnected checkout does not register a Project, and there is no internal Order Project. Productive models/workflows/skills and **STAGE external-reference grants** bind to its exact identity; grants are edited only in Project configuration through the existing OrderConfig expected-SHA owner. ATTENTION/disconnected rows remain inactive, never silently rebound.

Connecting a repository is an explicit operator action. In a configured installation the repository inventory exposes **Add repository** as the action for adding another target; it does not leave an always-open field labeled "Connect target repository" that can be mistaken for editing/replacing the current repository. Activating Add repository opens the bounded add flow, and Order validates the candidate root before adding it to productive configuration. Filesystem search, parent-directory guessing and implicit adoption are not acceptable connection mechanisms.

Existing repository entries expose their own current state/details/actions. The exact Git root is not presented as an ordinary editable text field after connection; a different repository is added explicitly and the existing one may be disconnected explicitly.

Disconnecting a repository removes it from the installation's productive repository set only. It must not delete repository-owned WorkItem/lifecycle Markdown, Git history or project authority. Every disconnect mutation requires an explicit destructive confirmation that identifies the selected repository and states this non-deletion consequence before mutation. Cancelling/dismissing confirmation performs no mutation. Disconnect remains blocked while productive work in that repository is active. Reconnecting the same valid repository rediscovers its portable WorkItems and lifecycle documents through the normal canonical source path.

### 7.3 Repository-owned document location

The WorkItem/lifecycle document destination is a **repository-owned project setting**, not a second installation-global folder preference.

The Settings repository detail exposes the effective document root resolved from the repository's canonical project manifest, including the default when no explicit override exists.

For a repository with no governed WorkItem/lifecycle documents yet, an operator may choose a valid repository-contained document root through the repository configuration flow.

For a repository that already contains governed WorkItem/lifecycle documents, changing the document root is not a simple field edit. It is an explicit migration operation that must:

- show the current and proposed repository-relative document roots before mutation;
- move the governed document set as one bounded operation;
- preserve WorkItem identities and document bytes;
- update the repository-owned project configuration atomically with the move;
- avoid leaving two productive document roots;
- provide rollback/recovery if the migration cannot complete.

If those guarantees cannot be satisfied, Order must block the root change rather than update configuration and strand existing documents.

### 7.4 OpenCode account configuration

The Settings OpenCode accounts area exposes the complete saved-account inventory from Order's private OpenCode namespace.

It shows:

- active account;
- other saved accounts;
- authentication attention state;
- Add account;
- Switch;
- Rename;
- any safe disconnect/removal capability only when supported by the pinned OpenCode contract.

The compact account control in the application shell is a current-state/quick-access affordance, not a second account-management implementation. Full account configuration belongs to Settings.

Account configuration does not change repository selection or any Project's selected provider/model identity.

### 7.5 Configuration information hierarchy

Settings uses a compact settings/inventory presentation:

- persistent chrome contains only identity, state and actions needed for the current decision;
- routine explanatory guidance is available on demand rather than repeated as permanent instructional bands;
- exact filesystem paths, credential ids and other diagnostic identifiers are secondary details unless required to disambiguate;
- actionable blockers remain visible and explicit;
- the same fact has one primary presentation location, with shell mirrors limited to concise current-state context.

This keeps setup discoverable without turning Settings into a vertically stacked collection of explanatory panels.

## 8. First-run and recovery experience

The first productive workbench experience must make readiness obvious.

When configuration is incomplete, the workbench presents a bounded setup/recovery surface identifying each unresolved concern and its direct action. At minimum:

- **OpenCode account required** → Add OpenCode account;
- **Target repository required** → configure/select target repository;
- **Repository configuration needs attention** → inspect and resolve the specific repository/project problem.

Setup/recovery is not a separate product or alternate configuration authority. It is a guided presentation over the same canonical configuration/account/repository state used by normal operation.

The workbench must not expose an empty queue as if the installation were ready when the reason for the empty/failed experience is unresolved configuration.

## 9. Update behavior

An update must be non-destructive by default.

For every governed configuration concern, the update outcome is exactly one of:

- **retained** — current valid state remains current;
- **migrated** — supported prior state is deterministically converted;
- **requires operator action** — the state cannot be safely inferred and is surfaced explicitly;
- **blocked** — continuing would risk loss/corruption or create ambiguous authority.

Order must not silently fall back to a new default when a previously configured productive value becomes unresolved.

A successful update reports any configuration that still requires operator action before productive use.

## 10. Functional requirements

### GW-FR-079-PRODUCTIVE-INSTALLATION-READINESS

**Required behavior:** Order makes successful fresh-install completion contingent on the productive-bootstrap requirements owned by `GW-FR-007-GUIDED-PRODUCTIVE-BOOTSTRAP`, while separately supporting explicit post-install/update recovery when readiness later becomes incomplete. The selected OpenCode account is an explicit trusted integration under `GW-FR-105-PRODUCTIVE-MODEL-CONTEXT-AUTHORITY-CLOSURE`; provider-native Library/MCP semantics do not create a separate readiness blocker.

**Acceptance criterion:** a fresh installation does not report success until the required OpenCode account, valid initial target repository, that Project's explicit usable model selection and productive daemon/readiness conditions are satisfied. Other connected Projects may require their own model configuration; they must show individual readiness blockers without excluding a separately READY Project. An established installation with incomplete Project settings remains configuration-capable.

**Failure/negative behavior:** mandatory fresh-install setup must not be deferred past reported installer success, including on retry or unresolved installation history under §2. Post-install unresolved readiness must not appear only as an internal daemon error, empty unexplained workbench, downstream provider/workflow failure, or a falsely READY state.

### GW-FR-080-CONFIGURATION-CONTINUITY

**Required behavior:** install/update retains valid current configuration and deterministically migrates supported predecessor configuration before asking for replacement input.

**Acceptance criterion:** upgrading retains proven current Project-scoped model, repository and other productive choices without unnecessary re-entry. Unscoped historical choices remain protected adoption evidence until explicitly attributed to a registered Project. With shipped defaults, fresh installation and upgrade select identical current R3 instructions for new Runs. Preserve Project customizations and previously bound methods under GW-DOC-CANONICAL-CONTRACTS §35.12.

**Failure/negative behavior:** updates must not reset valid configuration to defaults or prompt for data that can be proven from canonical existing state.

### GW-FR-081-OPENCODE-ACCOUNT-CONTINUITY

**Required behavior:** saved OpenCode accounts are preserved when they already belong to the retained/migrated Order private OpenCode namespace; otherwise Order requires explicit account setup without copying secrets from unrelated namespaces.

**Acceptance criterion:** a retainable saved account survives upgrade and remains selectable; an installation with no retainable account enters an explicit Add-account-required condition before productive OpenCode work.

**Failure/negative behavior:** Order must not silently import ambient credential secrets, fabricate account state, or require re-authentication when the installation-owned OpenCode state was validly preserved.

### GW-FR-082-REPOSITORY-AND-DOCUMENT-CONTINUITY

**Required behavior:** configured target repositories and repository-owned WorkItem/lifecycle documents survive supported upgrades through retention or bounded deterministic migration.

**Acceptance criterion:** after upgrade, previously configured valid repositories remain configured and their portable WorkItems/lifecycle Markdown are discoverable at the current repository-owned locations with the same WorkItem identities.

**Failure/negative behavior:** upgrade must not silently drop repository configuration, strand governed documents in a second productive location, guess an ambiguous target repository or fabricate missing runtime history.


### GW-FR-091-FIRST-CLASS-INSTALLATION-CONFIGURATION

**Required behavior:** Installation Settings owns shared capabilities; a registered Project's productive model, workflow/method and STAGE reference edits belong only to that Project's configuration destination under §7. Both retain the canonical Project registry and persistence.

**Acceptance criterion:** operators manage shared capabilities in Settings and enter Models, Workflows or References from the registered Project context, without a separate Project picker in the editor or a second configuration owner.

**Failure/negative behavior:** no duplicate editor in WorkItems, popovers or installer prompts, browser-local stores, implicit Project or global productive default.

### GW-FR-095-CENTRALIZED-APPLICATION-SETTINGS

**Required behavior:** installation-global repository/account/provider catalog, Skill library and diagnostics are edited in Installation Settings; productive Project model, workflow/skill/prompt/content and STAGE reference grants are edited only in the routed Project configuration. Other surfaces may inspect or deep-link but cannot own a second editor.

**Acceptance criterion:** the toolbar exposes Configure Project even with one registered Project; Project Models/Workflows/References retain exact identity through navigation, refresh and history with guarded dirty/pending switching and no editor-local Project picker.

**Failure/negative behavior:** global Settings cannot edit productive Project assignments; no WorkItem drawer, transient popover, fallback, duplicated form or reused ProjectId from a different root can substitute the active Project.

### GW-FR-092-CONNECTED-REPOSITORY-CONFIGURATION

**Required behavior:** connected repositories are explicitly manageable as exact validated Git roots, each showing its repository-owned effective WorkItem document root and current readiness/context. Additional targets are added through an explicit Add repository flow; disconnect is a confirmed destructive configuration action.

**Acceptance criterion:** an operator can add a valid repository, inspect existing repository state, request disconnect, review a confirmation that identifies the repository and explains that repository-owned Markdown/Git history are retained, cancel without mutation, or confirm the disconnect; current context remains distinguishable from repository ownership without relying on `repositoryRoots[0]` or filesystem inspection.

**Failure/negative behavior:** Order must not infer repository connections recursively, hide document destination, expose an ambiguous always-open "Connect target repository" field as if it edited the existing connection, disconnect on one click without confirmation, delete repository-owned documents when disconnecting, or treat a presentation selection as ownership mutation.

### GW-FR-093-DOCUMENT-ROOT-MIGRATION-SAFETY

**Required behavior:** changing the repository-owned WorkItem document root after governed documents exist is a bounded explicit migration, not an ordinary path-value update.

**Acceptance criterion:** the operator sees source/destination before migration; successful completion leaves one productive document root with identities/content preserved and repository project configuration aligned to that root.

**Failure/negative behavior:** document-root changes must not create dual productive roots, orphan existing WorkItems, silently re-identify work or update configuration without moving the governed document set.

## 11. Explicit non-goals

This functional design does not authorize:

- copying OpenCode credential secrets into Order configuration or SQLite;
- importing credentials from arbitrary global/ambient OpenCode installations;
- recursive filesystem guessing to discover target repositories;
- preserving obsolete configuration merely by supporting two productive configuration models indefinitely;
- reconstructing Run/approval/execution history from migrated Markdown;
- a second setup/configuration store owned by the browser;
- changing the WorkItem lifecycle.

## 12. Downstream design obligations

P4/P6 and implementation work must resolve, without changing the functional behavior above:

1. the exact readiness projection exposed by daemon/API/UI;
2. the exact supported account-state retention/migration boundaries;
3. the exact supported repository/config versions and deterministic upgrade mapping;
4. the installer rollback boundary for configuration/document migration;
5. the single Configuration surface and its repository/account mutation commands;
6. the exact connected-repository add/remove safety rules and active-work blockers;
7. the exact repository-owned document-root update/migration transaction and rollback behavior;
8. the repository-context selector/presentation behavior owned by `GW-DOC-WORKBENCH-UX-V2`;
9. implementation of fresh install, current-version update, predecessor update, retained/missing account, exact repository retention, connect/disconnect, document-root configuration/migration, ambiguous repository recovery, repository-document migration and post-install productive blocking; verification follows `GW-DOC-AGENT-OPERATING-RULES` for Order repository work.

## OpenCode account management requirements

### GW-FR-073-OPENCODE-ACCOUNT-VISIBILITY

**Required behavior:** the global application shell shows the active saved OpenCode account and provides one account-management entry point independent of WorkItem/project state.

**Acceptance criterion:** the operator can tell which saved OpenCode login will be used by subsequent OpenCode Go work without opening a terminal or inspecting OpenCode state files.

**Failure/negative behavior:** the active account must not be hidden inside a provider/model picker, WorkItem Context panel or developer-only diagnostics.

### GW-FR-074-OPENCODE-SAVED-ACCOUNT-SWITCHING

**Required behavior:** all saved OpenCode accounts remain available and the operator can switch the active account without deleting/re-authenticating the others.

**Acceptance criterion:** switching from account A to B and later back to A changes only the active saved OpenCode account; each registered Project's model configuration remains unchanged.

**Failure/negative behavior:** account switching must not be implemented as provider switching, destructive logout/re-login, per-WorkItem credential state or an Order-owned duplicate credential store.

### GW-FR-075-OPENCODE-ACCOUNT-LOGIN

**Required behavior:** the browser can add another OpenCode account through OpenCode's own external device/OAuth login flow while Order stores no credential secret.

**Acceptance criterion:** the operator supplies a human label (email recommended), completes OpenCode authentication externally, and the resulting saved account becomes available/active in the account manager.

**Failure/negative behavior:** Order must not expose the private OpenCode server UI/listener, render secret-bearing credential values, or require terminal login for the normal browser workflow.

### GW-FR-076-OPENCODE-ACCOUNT-MUTATION-SAFETY

**Required behavior:** account Add/Switch/Rename is blocked while any Order Run is RUNNING or WAITING_FOR_INPUT and only one account mutation/login attempt may be active at a time.

**Acceptance criterion:** no productive Order Run can straddle an OpenCode account identity change.

**Failure/negative behavior:** account mutation must not race active provider work or use provider failure as the mechanism for detecting an unsafe switch.
