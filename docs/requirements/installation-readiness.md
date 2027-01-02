# Installation readiness and configuration continuity

**Status:** Binding functional design  
**Canonical concern ID:** `GW-DOC-INSTALLATION-READINESS`  
**Versioned concern ID:** `GW-DOC-INSTALLATION-READINESS-V2`  
**Pyramid layer:** P3 functional requirements

## 1. Purpose

This document owns **installation readiness, upgrade continuity, configuration and verified installation-local state recovery**. For the SQLite lifecycle target of `GW-DOC-SYSTEM-BRIEF-V2`, the original V1 remains operative in the pre-cutover installed Git-native runtime; this edition is prospective until exclusive activation.

It defines what Order must preserve, migrate, prompt for and expose when an installation is created or updated. It does not own credential storage mechanics, filesystem layouts, daemon process topology, HTTP contracts or migration implementation. Those remain downstream concerns.

The design objective is:

> An install or upgrade must preserve valid productive state when it can be proven, surface unresolved state explicitly when it cannot, and never make the operator rediscover missing configuration through a failed workflow.

This concern covers:

- OpenCode saved-account continuity;
- target-repository configuration continuity;
- installation-local SQLite lifecycle continuity, stopped-writer backup/restore and separate preservation of predecessor evidence;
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
5. repository-local project authority/manifest configuration to be valid or have an explicit recovery path, separately from the selected installation-local WorkItem state.

When available installation evidence cannot distinguish a prior completed installation from an interrupted first run, do not assume update eligibility. The installer may ask the operator to explicitly confirm that installation admission for the identified deployment previously completed (ordinary successful installation/update or an explicit committed-but-finalization-incomplete result); this is an installation-history decision, not confirmation of current readiness or of cleanup completion. Only a complete identified deployment plus an affirmative answer permits established-system recovery. A negative, unknown or blank answer takes the fresh/unproven admission path, retaining still-valid existing choices; cancellation or unavailable interactive input stops before mutation. Partial installation residue alone never qualifies; when an interrupted update needs restoration of its prior deployment, expose the existing retained recovery material and require explicit resolution rather than guessing or deleting it. No automatic re-authentication or re-entry of proven valid choices is required merely to resolve historical ambiguity.

Readiness is derived from canonical configuration and integration state. It is not a second lifecycle state and need not be persisted as an independent status value.

After installation, a missing readiness condition blocks only the productive behavior that requires it. The workbench remains available so the operator can complete or recover configuration.

## 3. Installation and upgrade continuity policy

Order follows **preserve first, prompt second**.

On install/update:

1. valid current configuration is retained;
2. the installer updates only a current Order installation under exclusive custody. It never takes over another installation or rewrites unsupported settings;
3. predecessor WorkItem Markdown, approvals and history remain untouched. Only the separate offline tool in §6 may interpret them;
4. existing OpenCode saved-account state is retained within the installation-owned private OpenCode namespace;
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
- unsupported configurations fail unchanged without inferring replacement roots;
- repository-local project manifests remain authoritative for governance; WorkItem identity, selected SOURCE and lifecycle revisions remain installation-local SQLite state;
- existing current repository selection/default context is retained where it is still valid.

If a repository root is ambiguous, Order requires the operator to resolve it without filesystem search or path proximity guesses.

A fresh installation configured for a valid repository **does not** reconstruct WorkItems from a clone or predecessor Markdown. Only an explicitly restored, verified installation-local state bundle restores its queue and approval/evidence history.

## 6. Installation-local lifecycle continuity and verified recovery

A clean successor activation uses a newly selected private SQLite state root after the prior writer has stopped and its pending effects have settled. A clone alone cannot recover WorkItems. Installation, update and normal operation never interpret predecessor WorkItems.

An operator may explicitly migrate WorkItems offline from the immediately preceding Git-native format defined by `GW-DOC-CANONICAL-CONTRACTS` §32. Preview must identify each item, its source and intended result or a precise blocker without writing. Apply must verify unchanged inputs and exclusive custody, preserve the originals including historical signatures and evidence, and produce an inactive, independently verifiable current backup. The operator restores it separately. No settings conversion, partial queue, manufactured decision, inherited execution permission or automatic activation is permitted. Unsupported or ambiguous material blocks migration without changing the source.

The existing offline CLI/installer effect owners must support operator-controlled **complete backup and isolated restore** of the current SQLite database including WAL, evidence, configuration/account material, retained Order authority and all actual required Git commits/objects. Backup requires verified stopped-writer custody and produces an exact read-back/hash inventory; restore requires a new empty private state root, verified inventory, schema/foreign-key/integrity checks and material/Approval/RunEvent/evidence/Git-object proof **before activation**. Reject missing, foreign, corrupt or incomplete material without enabling an empty replacement or replaying consent. Preserve the original root and independently required project Git, account and setup safety. The P6/P4 owners define exact CLI/transaction/path contracts; no backup daemon, migration framework, sync or implicit service switch.

## 7. Installation Settings and Project configuration

Order has two distinct configuration destinations in one application shell. **Installation Settings** owns connected Git repositories, OpenCode accounts/provider capability, reusable Skill library definitions and application diagnostics; successor WorkItem revisions are installation-local SQLite with no repository document-root management. **Project configuration** owns each registered Project's productive default model, workflow assignment models/prompts/skill references/content and STAGE external-reference grants. Both use the existing Project registry and versioned configuration owners under GW-DOC-CANONICAL-CONTRACTS §35.12: there is no second database, registry, writer or global productive model.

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
- the configured Project identity and repository Git root (WorkItem SOURCE/revisions remain installation-local);
- whether it is the current queue/creation context;
- actions appropriate to that repository's state.

A repository is connected only when Order has validated an exact Git top-level root and its manifest against OrderConfig.repositoryRoots. An unconnected checkout does not register a Project, and there is no internal Order Project. Productive models/workflows/skills and **STAGE external-reference grants** bind to its exact identity; grants are edited only in Project configuration through the existing OrderConfig expected-SHA owner. ATTENTION/disconnected rows remain inactive, never silently rebound.

Connecting a repository is an explicit operator action. In a configured installation the repository inventory exposes **Add repository** as the action for adding another target; it does not leave an always-open field labeled "Connect target repository" that can be mistaken for editing/replacing the current repository. Activating Add repository opens the bounded add flow, and Order validates the candidate root before adding it to productive configuration. Filesystem search, parent-directory guessing and implicit adoption are not acceptable connection mechanisms.

Existing repository entries expose their own current state/details/actions. The exact Git root is not presented as an ordinary editable text field after connection; a different repository is added explicitly and the existing one may be disconnected explicitly.

Disconnecting a repository removes it from the productive project set only. It must never delete immutable installation-local WorkItem history, project Git history, protected evidence or project authority. Every disconnect mutation requires an explicit destructive confirmation that identifies the selected repository and states this non-deletion consequence before mutation. Cancelling/dismissing confirmation performs no mutation. Disconnect remains blocked while productive work in that repository is active. Reconnecting the same valid repository never discovers or imports predecessor WorkItems; already present installation-local WorkItems remain available only under their original validated Project/root and currentness guards.

### 7.3 WorkItem storage boundary in repository settings

The Project configuration displays its exact repository Git root and governed project identity; WorkItem content is not located by a configurable repository document root. No WorkItem root field, relocation, document-root migration or repo-local lifecycle-document Git command is available after cutover. Preserve existing independently necessary project/configuration and repository Git commands without duplicating their owners.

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
- **refreshed** — verified shipped instruction content is updated within the current format, preserving Project choices;
- **requires operator action** — the state cannot be safely inferred and is surfaced explicitly;
- **blocked** — continuing would risk loss/corruption or create ambiguous authority.

Order must not silently fall back to a new default when a previously configured productive value becomes unresolved.

A successful update reports any configuration that still requires operator action before productive use.

## 10. Functional requirements

### GW-FR-079-PRODUCTIVE-INSTALLATION-READINESS
<!-- order-requirement:GW-FR-079-PRODUCTIVE-INSTALLATION-READINESS -->

**Required behavior:** Order makes successful fresh-install completion contingent on the productive-bootstrap requirements owned by `GW-FR-007-GUIDED-PRODUCTIVE-BOOTSTRAP`, while separately supporting explicit post-install/update recovery when readiness later becomes incomplete. The selected OpenCode account is an explicit trusted integration under `GW-FR-105-PRODUCTIVE-MODEL-CONTEXT-AUTHORITY-CLOSURE`; provider-native Library/MCP semantics do not create a separate readiness blocker.

**Acceptance criterion:** a fresh installation does not report success until the required OpenCode account, valid initial target repository, that Project's explicit usable model selection and productive daemon/readiness conditions are satisfied. Other connected Projects may require their own model configuration; they must show individual readiness blockers without excluding a separately READY Project. An established installation with incomplete Project settings remains configuration-capable.

**Failure/negative behavior:** mandatory fresh-install setup must not be deferred past reported installer success, including on retry or unresolved installation history under §2. Post-install unresolved readiness must not appear only as an internal daemon error, empty unexplained workbench, downstream provider/workflow failure, or a falsely READY state.

### GW-FR-080-CONFIGURATION-CONTINUITY
<!-- order-requirement:GW-FR-080-CONFIGURATION-CONTINUITY -->

**Required behavior.** Install and update retain valid current configuration. Refuse unsupported settings unchanged. Refresh only proven shipped instructions under `GW-DOC-CANONICAL-CONTRACTS` §35.12.

**Acceptance criterion:** upgrading retains proven current Project-scoped model, repository and other productive choices without unnecessary re-entry. Unscoped historical choices remain protected adoption evidence until explicitly attributed to a registered Project. With shipped defaults, fresh installation and upgrade select identical current R3 instructions for new Runs. Preserve Project customizations and previously bound methods under GW-DOC-CANONICAL-CONTRACTS §35.12.

**Failure/negative behavior:** updates must not reset valid configuration to defaults or prompt for data that can be proven from canonical existing state.

### GW-FR-081-OPENCODE-ACCOUNT-CONTINUITY
<!-- order-requirement:GW-FR-081-OPENCODE-ACCOUNT-CONTINUITY -->

**Required behavior.** Preserve saved accounts in Order's private OpenCode namespace. Require explicit account setup otherwise. Never copy secrets from another namespace.

**Acceptance criterion:** a retainable saved account survives upgrade and remains selectable; an installation with no retainable account enters an explicit Add-account-required condition before productive OpenCode work.

**Failure/negative behavior:** Order must not silently import ambient credential secrets, fabricate account state, or require re-authentication when the installation-owned OpenCode state was validly preserved.

### GW-FR-082-REPOSITORY-AND-DOCUMENT-CONTINUITY
<!-- order-requirement:GW-FR-082-REPOSITORY-AND-DOCUMENT-CONTINUITY -->

**Required behavior:** Configured target repositories, valid configuration/account state and original predecessor evidence survive the clean SQLite cutover; new productive lifecycle history comes only from the selected installation-local root.

**Acceptance criterion.** A stopped-writer backup restores exact current SQLite revisions, evidence and required Git objects to an isolated root. The optional offline migration in §6 accounts for every WorkItem and preserves the original history unchanged. Refusal, interruption and retry never expose a partial queue or duplicate a decision.

**Failure/negative behavior:** No automatic WorkItem importer, clone-derived queue, ambiguous external object or dual productive authority.

### GW-FR-091-FIRST-CLASS-INSTALLATION-CONFIGURATION
<!-- order-requirement:GW-FR-091-FIRST-CLASS-INSTALLATION-CONFIGURATION -->

**Required behavior:** Installation Settings owns shared capabilities; a registered Project's productive model, workflow/method and STAGE reference edits belong only to that Project's configuration destination under §7. Both retain the canonical Project registry and persistence.

**Acceptance criterion:** operators manage shared capabilities in Settings and enter Models, Workflows or References from the registered Project context, without a separate Project picker in the editor or a second configuration owner.

**Failure/negative behavior:** no duplicate editor in WorkItems, popovers or installer prompts, browser-local stores, implicit Project or global productive default.

### GW-FR-095-CENTRALIZED-APPLICATION-SETTINGS
<!-- order-requirement:GW-FR-095-CENTRALIZED-APPLICATION-SETTINGS -->

**Required behavior:** installation-global repository/account/provider catalog, Skill library and diagnostics are edited in Installation Settings; productive Project model, workflow/skill/prompt/content and STAGE reference grants are edited only in the routed Project configuration. Other surfaces may inspect or deep-link but cannot own a second editor.

**Acceptance criterion:** the toolbar exposes Configure Project even with one registered Project; Project Models/Workflows/References retain exact identity through navigation, refresh and history with guarded dirty/pending switching and no editor-local Project picker.

**Failure/negative behavior:** global Settings cannot edit productive Project assignments; no WorkItem drawer, transient popover, fallback, duplicated form or reused ProjectId from a different root can substitute the active Project.

### GW-FR-092-CONNECTED-REPOSITORY-CONFIGURATION
<!-- order-requirement:GW-FR-092-CONNECTED-REPOSITORY-CONFIGURATION -->

**Required behavior:** Connected repositories remain explicit validated Git roots, separate from the installation-local WorkItem store.

**Acceptance criterion:** Add/disconnect retains current Project association safeguards, confirms destructive effects and never deletes historical WorkItems or project Git.

**Failure/negative behavior:** No WorkItem document-root control, implicit discovery or second Project owner.

### GW-FR-093-DOCUMENT-ROOT-MIGRATION-SAFETY
<!-- order-requirement:GW-FR-093-DOCUMENT-ROOT-MIGRATION-SAFETY -->

**Required behavior:** The successor removes productive WorkItem-document root configuration and relocation; clean cutover retains predecessor evidence outside its runtime.

**Acceptance criterion:** A newly activated installation has no lifecycle document-root option or converter; verified restore and existing repository setup remain available.

**Failure/negative behavior.** No installed compatibility reader, root migration, hidden data deletion or simultaneous state writer.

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
2. the supported account-state retention boundary;
3. the exact supported repository/config versions and deterministic upgrade mapping;
4. existing installer rollback for configuration and the separately verified offline SQLite/evidence/Git backup/restore;
5. the single Configuration surface and its repository/account mutation commands;
6. the exact connected-repository add/remove safety rules and active-work blockers;
7. removal of WorkItem document-root controls, retaining independent repository configuration and Git identity recovery;
8. the repository-context selector/presentation behavior owned by `GW-DOC-WORKBENCH-UX-V3`;
9. proof of fresh install, separate offline WorkItem migration, exact repository/account continuity, complete offline backup and isolated restore, missing-evidence refusal and post-install productive blocking under `GW-DOC-AGENT-OPERATING-RULES` permissions.

## OpenCode account management requirements

### GW-FR-073-OPENCODE-ACCOUNT-VISIBILITY
<!-- order-requirement:GW-FR-073-OPENCODE-ACCOUNT-VISIBILITY -->

**Required behavior:** the global application shell shows the active saved OpenCode account and provides one account-management entry point independent of WorkItem/project state.

**Acceptance criterion:** the operator can tell which saved OpenCode login will be used by subsequent OpenCode Go work without opening a terminal or inspecting OpenCode state files.

**Failure/negative behavior:** the active account must not be hidden inside a provider/model picker, WorkItem Context panel or developer-only diagnostics.

### GW-FR-074-OPENCODE-SAVED-ACCOUNT-SWITCHING
<!-- order-requirement:GW-FR-074-OPENCODE-SAVED-ACCOUNT-SWITCHING -->

**Required behavior:** all saved OpenCode accounts remain available and the operator can switch the active account without deleting/re-authenticating the others.

**Acceptance criterion:** switching from account A to B and later back to A changes only the active saved OpenCode account; each registered Project's model configuration remains unchanged.

**Failure/negative behavior:** account switching must not be implemented as provider switching, destructive logout/re-login, per-WorkItem credential state or an Order-owned duplicate credential store.

### GW-FR-075-OPENCODE-ACCOUNT-LOGIN
<!-- order-requirement:GW-FR-075-OPENCODE-ACCOUNT-LOGIN -->

**Required behavior:** the browser can add another OpenCode account through OpenCode's own external device/OAuth login flow while Order stores no credential secret.

**Acceptance criterion:** the operator supplies a human label (email recommended), completes OpenCode authentication externally, and the resulting saved account becomes available/active in the account manager.

**Failure/negative behavior:** Order must not expose the private OpenCode server UI/listener, render secret-bearing credential values, or require terminal login for the normal browser workflow.

### GW-FR-076-OPENCODE-ACCOUNT-MUTATION-SAFETY
<!-- order-requirement:GW-FR-076-OPENCODE-ACCOUNT-MUTATION-SAFETY -->

**Required behavior:** account Add/Switch/Rename is blocked while any Order Run is RUNNING or WAITING_FOR_INPUT and only one account mutation/login attempt may be active at a time.

**Acceptance criterion:** no productive Order Run can straddle an OpenCode account identity change.

**Failure/negative behavior:** account mutation must not race active provider work or use provider failure as the mechanism for detecting an unsafe switch.
