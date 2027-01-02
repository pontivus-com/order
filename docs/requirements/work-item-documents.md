# Portable WorkItem documents and governed authoring catalog

**Status:** Binding functional design  
**Canonical concern ID:** `GW-DOC-WORK-ITEM-DOCUMENT-SYSTEM`  
**Versioned concern ID:** `GW-DOC-WORK-ITEM-DOCUMENT-SYSTEM-V3`  
**Pyramid layer:** P3 functional requirements

## 1. Purpose

For the prospective SQLite successor edition under `GW-DOC-SYSTEM-BRIEF-V2`, WorkItem identity, originating intent and immutable lifecycle revisions belong to **installation-local Order SQLite**; project Git retains code/governance/protected execution authority. The V2 predecessor edition remains productive in the legacy installed runtime until verified exclusive cutover. The stable `GW-FR-*` identifiers remain unchanged even where historical names contain “PORTABLE”.

This document owns four kinds, catalog/controlled authoring, SOURCE classification/provenance/freshness, revision and queue semantics. P6 owns typed schema/storage, the lifecycle owner owns phase decisions, and separate owners govern review, execution, verification, Git and recovery.

## 2. Reference basis

The external systems below are prior-art evidence only. Their behavior is not copied into this document.

- `GW-DOC-REF-OPENSPEC-V1-2026-11-12` supports the decision to make workflow/artifact/template structure a versioned catalog rather than hard-coded form behavior.
- `GW-DOC-REF-SPEC-KIT-V1-2026-11-12` supports distinct software-work entry intents and evidence-first diagnosis/assessment rather than forcing every request into one feature path.
- `GW-DOC-REF-KIRO-SPECS-V1-2026-11-12` supports work-type-specific specification variants and explicit preservation of unchanged behavior for defects.
- `GW-DOC-REF-BMAD-V1-2026-11-12` supports keeping implementation, independent review and testing as distinct downstream activities that consume explicit intent.

Order's own lifecycle and authority model remain controlling where any external practice differs.

## 3. Product model

One immutable WorkItem ID and selected typed SOURCE revision own originating request, project/schema, concerns, title and immutable linked-remediation parent. Existing WorkItem state owns phase, decisions, Run/Approval association and the derived Project/root projection, not a second writable source. Saved, proposed, selected, human-accepted and signed revisions are different facts; no file presence grants consent.

R1, R2, DESIGN, PLAN and R3 are immutable JSON revisions with exact WorkItem/role/revision identities and current-role selections. Human narrative remains Markdown within canonical values. A repository clone cannot reconstruct installation-local WorkItems; verified backup/restore is required. Original pre-cutover Markdown and approvals stay read-only predecessor evidence outside productive successor state.

## 4. WorkItem kinds

The v1 authoring catalog has exactly four software-work kinds:

| Kind | Operator intent | Delivery consequence |
|---|---|---|
| `CHANGE` | Introduce or change software behavior/capability | May proceed through the delivery lifecycle after factual closure |
| `DEFECT` | Existing software behavior appears incorrect | Requires evidence/root-cause closure before remediation delivery |
| `INVESTIGATION` | Establish a technical fact or answer a software-engineering question | May terminate with an evidence-backed finding and no software mutation |
| `AUDIT` | Evaluate an existing artifact, implementation or change against explicit authority/criteria | May terminate with findings/verdict and no software mutation |

Domain/application classifications such as UI, security, data, API, performance or CI are **concerns**, not WorkItem kinds.

Implementation, testing and review are not WorkItem kinds. They are downstream activities governed by the existing signed task and validation system. A request to add/change test capability is a `CHANGE`; a request to evaluate whether behavior is correct is an `AUDIT` or `INVESTIGATION` according to its purpose.

An `INVESTIGATION` or `AUDIT` finding that authorizes no code change must be allowed to close without manufacturing requirements/design/plan/execution artifacts. When such a finding identifies new delivery work, that delivery intent becomes an explicitly linked `CHANGE` or `DEFECT` WorkItem and traverses the normal delivery authority boundary independently.

Linked remediation is same-project only. The completed investigation/audit remains terminal and unchanged; remediation is a distinct source-backed WorkItem. The portable `derivedFromWorkItemId` link is immutable provenance, not execution authority and not a general relationship graph. Creation may establish that link only from a currently completed same-project `INVESTIGATION`/`AUDIT` to a new `CHANGE`/`DEFECT`. Cross-project follow-up is created separately without overloading this lineage.

## 5. Canonical SOURCE identity and authoring

The typed SOURCE stores versioned content, projectId, pinned schemaId, concernIds, immutable optional derivedFromWorkItemId, a human title and exact Markdown intent. The existing WorkItem ID and SOURCE revision identity are system-owned; schemaId selects one of the four kinds. No repository path, file front matter or H1 is a productive identity. Stage/status/outcome/Run/Approval remain independently owned existing lifecycle facts.

The operator selects Project/kind/concerns from the governed catalog and authors title/request, not process identifiers. A guarded SOURCE Save makes a new immutable revision, never changes past bytes or accepts a phase. P6 owns the exact schema, canonical encoding and conflict/Project guards.

## 6. Governed WorkItem schema and template catalog

Order provides one canonical resolved authoring catalog. The UI, Markdown creator, source validator and agent-intake path consume that same catalog; none owns a parallel list.

The canonical catalog selects one typed SOURCE and role schema per kind for creation and continuation. Retired repository formats remain historical predecessor evidence outside successor runtime; no discovery, converter or fallback is productive after cutover.

The predecessor's v1/v2/v3 templates retain their recorded historical meaning. Only the separate offline tool under `GW-DOC-INSTALLATION-READINESS` §6 may map proved source facts to current typed revisions. It distinguishes proposals from selected material and preserves original bytes and provenance. Missing decisions, dispositions, dependencies or bindings cannot be inferred. Investigation/Audit terminate at R1 without delivery tasks.

A WorkItem pins its schema when created or first adopted. A later Order release may offer a newer default schema, but it must not silently reinterpret an existing WorkItem under the newer schema.

The schema determines:

- applicable WorkItem kind;
- intake template;
- permitted stage/template set;
- allowed successful R1 completion set;
- required source-document sections;
- the canonical Order authority each generated stage artifact must satisfy.

Lifecycle prerequisite ordering and stage ownership remain governed solely by `GW-DOC-WORK-LIFECYCLE` and `GW-DOC-LIFECYCLE-CONTEXT`; the schema catalog does not create a second artifact/stage DAG.

Templates guide content; they do not create a second definition of R1/R2/DESIGN/PLAN/R3 semantics. Stage templates must cite and conform to the canonical stage owner rather than restating those rules as an independent specification.

Published schema pins preserve exact original meaning; the successor rejects unsupported predecessor formats without migration. Earlier negative R1 outcomes never authorize a new Change/Defect terminal completion.

### 6.1 Historical predecessor delivery schema v2 authority hygiene

The former conversion interpreted `change-v1` and `defect-v1` with their original templates and validation semantics.

The v2 Change and Defect templates preserve the existing intake and R1 evidence semantics and replace the shared generic downstream delivery templates with kind-specific R2/DESIGN/PLAN templates and one strengthened delivery R3 template. Their R1 templates preserve the v1 evidence-section structure while binding lifecycle-context V2. The same intake through PLAN templates apply to v3.

Predecessor Change/Defect v2 DESIGN templates are not reduced package-local design summaries. They carry the complete `GW-DOC-SPECIFICATION-STANDARD` S7 content obligations, including existing capability/reuse, behavior to replace/delete, necessary new concepts, decision rationale and rejected alternatives, so the productive design agent is told the same design-completeness contract later challenged by R3.

Predecessor Change/Defect v2 PLAN templates are likewise not reduced wrappers around the signed task block. They carry the complete `GW-DOC-SPECIFICATION-STANDARD` S8-S10 planning obligations: explicit task objectives/dependencies/traceability, module ownership/decomposition constraints and any required architecture-feedback checkpoints, expected production and test/validation surface, required deletions/replacements, completion evidence, the minimum-change forecast, the logical verification contract, and exactly one canonical `order-tasks` block. The block remains the single executable-task representation; the surrounding PLAN Markdown supplies the binding planning context required by S8-S10 and must not create a second task model.

The v2 R2 template contains a **functional authority disposition ledger**. Each material requirement is classified as exactly one of:

- `REFERENCE` — existing canonical P3 authority applies unchanged; the WorkItem records only its local consequence/acceptance and does not become a second normative owner;
- `DELTA` — the WorkItem changes an existing canonical P3 concern and identifies that owner explicitly;
- `LOCAL` — no existing canonical P3 concern owns the exact requirement, so the WorkItem owns it for this package without duplicating another concern.

These dispositions are requirement-authoring semantics, not new runtime state, persistence fields or WorkItem kinds. R3 independently challenges their correctness.

### 6.2 Historical predecessor Investigation/Audit v2 authority hygiene

The former conversion interpreted `investigation-v1` and `audit-v1` with their original intake/R1 templates and lifecycle-context V1 authority references.

New Investigation and Audit authoring uses `investigation-v2` and `audit-v2`. These schemas do **not** add downstream delivery stages or change their allowed successful R1 outcomes. They preserve the existing intake/R1 content structure while binding the current `GW-DOC-WORK-ITEM-DOCUMENT-SYSTEM` and `GW-DOC-LIFECYCLE-CONTEXT` semantic owners. This prevents newly authored terminal-analysis work from inheriting historical lifecycle authority solely because its R1 document shape is unchanged.

## 7. Built-in intake template variants

The built-in templates must reduce authoring work while giving the first agent turn enough correctly classified intent.

| Kind | Template prompts |
|---|---|
| `CHANGE` | requested outcome; current context; known constraints/non-goals; relevant references/evidence |
| `DEFECT` | observed behavior; expected behavior; reproduction/evidence if known; behavior that must remain unchanged; impact/context |
| `INVESTIGATION` | question to answer; why the answer matters; known evidence/context; investigation boundary |
| `AUDIT` | target under audit; governing authority/criteria; audit scope/exclusions; evidence/verdict requested |

A template may leave sections empty when the operator does not know the answer. Missing facts are resolved by the owning Order lifecycle stage rather than guessed during intake.

## 8. Catalog-driven authoring interaction

Select a configured Project, one governed kind, optional concerns, title and human request. Order derives WorkItem ID, schema and origin rather than asking for process identifiers or repository document paths. The single guarded create transaction persists the WorkItem, immutable SOURCE and its selected head. The Workbench opens the selected SOURCE; creating or saving it never selects a phase. Exact Markdown narrative remains a field in the canonical JSON value.

## 9. Installation-local lifecycle content

The private SQLite store alone owns current and historical SOURCE/R1/R2/DESIGN/PLAN/R3. Address each role by WorkItem and immutable revision ID, not directory, document filename, title slug or file presence. A selected head is saved state, not human acceptance. Keep exact Markdown narrative inside the owning JSON revision.

Project Git and manifest remain authoritative for P2–P6, code and protected evidence. No WorkItem document root, lifecycle file stage/commit/status, file title or archive marker becomes productive successor authority. Repository cloning cannot recover the queue; recovery requires a verified state/evidence bundle under `GW-DOC-INSTALLATION-READINESS`.

## 10. Queue and revision reconciliation

Read the Project queue and selected SOURCE from the installation's SQLite state under Project access controls. Restarting or opening a saved/proposed/historical document changes no human decision and fabricates no stage. A clone or predecessor Markdown file cannot create a WorkItem in the successor runtime.

Only an unprogressed IDEA with no STAGE Run may correct projectId or schemaId using the existing SOURCE classifier. Guard configured target Project/root, immutable WorkItem ID/remediation parent and original historical Project attribution; atomically update existing WorkItem projection and selected SOURCE in one transaction. Any progressed, stale, foreign, duplicate or ambiguous input fails without a partial mutation.

## 11. SOURCE freshness and downstream identity

The selected SOURCE revision is the exact originating-intent root for queue, stage context, R3, Approval, execution and inspection. Any changed revision identity invalidates affected conformance/currentness even if rendered text is equal; independent valid judgments, previous revisions and the human-selected phase are retained.

### 11.1 Stage context

R1 receives the exact selected request; R2 receives applicable originating intent. Later stages use the selected SOURCE and admitted upstream revisions and authority under `GW-DOC-LIFECYCLE-CONTEXT`, never reconstruction from a title or repository Markdown.

### 11.2 Save/currentness

An admitted SAVE cannot compete with an active protected Run. SOURCE edits do not select Return/Advance; resumed stage work must revalidate the selected revision.

### 11.3 Sign-off/inspection

Approval binds exact SOURCE/PLAN/R3 revisions, frozen dependencies and external Git/Order material. A later draft or identical bytes with another revision cannot change historical approval or authorize stale execution.

### 11.4 Durable clarification

Human dialogue materially changing intent requires explicit guarded SOURCE Save or independently authorized project authority adoption. Model output and chat do not themselves amend SOURCE.

## 12. Functional requirements

### GW-FR-009-PORTABLE-WORK-ITEM-SOURCE
<!-- order-requirement:GW-FR-009-PORTABLE-WORK-ITEM-SOURCE -->

**Required behavior:** Every WorkItem has one installation-local immutable typed SOURCE/identity owner.

**Acceptance criterion:** Restart/verified restore recovers the same intent and ID; a clone alone creates none.

**Failure/negative behavior:** No fallback repository discovery or alternate writable SOURCE.

### GW-FR-010-GOVERNED-WORK-KIND-CATALOG
<!-- order-requirement:GW-FR-010-GOVERNED-WORK-KIND-CATALOG -->

**Required behavior:** authoring uses the fixed v1 `CHANGE`, `DEFECT`, `INVESTIGATION` and `AUDIT` kinds and resolves domain applicability separately through project concerns.

**Acceptance criterion:** the selected kind deterministically chooses the governed intake/schema path; users cannot invent arbitrary work-kind strings.

**Failure/negative behavior:** implementation/testing/review activities or domain concerns must not become ad-hoc WorkItem kinds that bypass the lifecycle.

### GW-FR-011-VERSIONED-AUTHORING-SCHEMAS
<!-- order-requirement:GW-FR-011-VERSIONED-AUTHORING-SCHEMAS -->

**Required behavior:** each WorkItem pins a versioned Order schema that resolves its intake template and applicable document route from one canonical catalog.

**Acceptance criterion:** changing the application's later default schema does not silently change the meaning/expected structure of an existing WorkItem.

**Failure/negative behavior:** UI code, database rows, prompts and file parsers must not maintain divergent template/workflow catalogs.

### GW-FR-012-CATALOG-DRIVEN-AUTHORING
<!-- order-requirement:GW-FR-012-CATALOG-DRIVEN-AUTHORING -->

**Required behavior:** normal authoring presents controlled selections for kind, project and concerns and derives system-owned metadata automatically.

**Acceptance criterion:** the ordinary creation path requires free typing only for the human document content such as its title/body; process identifiers are selected or derived.

**Failure/negative behavior:** operators must not type repository paths, concern IDs, origin strings, schema IDs, lifecycle states or artifact roles into ordinary creation forms.

### GW-FR-013-PORTABLE-QUEUE-RECONCILIATION
<!-- order-requirement:GW-FR-013-PORTABLE-QUEUE-RECONCILIATION -->

**Required behavior:** Queue selection comes from SQLite WorkItem/SOURCE, never repository source discovery.

**Acceptance criterion:** Archive, restart and same-base conflicts retain one identity and head.

**Failure/negative behavior:** File presence never fabricates a WorkItem, stage or approval.

### GW-FR-014-SOURCE-FRESHNESS
<!-- order-requirement:GW-FR-014-SOURCE-FRESHNESS -->

**Required behavior:** Selected SOURCE identity participates in freshness and dependent authorization.

**Acceptance criterion:** A changed revision invalidates dependent currentness even with equal title.

**Failure/negative behavior:** Do not rewrite historical proof or infer a human Return.

### GW-FR-015-SOURCE-CONTEXT-PROJECTION
<!-- order-requirement:GW-FR-015-SOURCE-CONTEXT-PROJECTION -->

**Required behavior:** Stage inputs derive from exact selected SOURCE/upstream revisions and resolved authority.

**Acceptance criterion:** R1 receives original human intent and later stages receive relevant admitted inputs.

**Failure/negative behavior:** No title, prompt summary or repository-file reconstruction.

### GW-FR-016-SOURCE-CONFORMANCE-IDENTITY
<!-- order-requirement:GW-FR-016-SOURCE-CONFORMANCE-IDENTITY -->

**Required behavior:** SOURCE revision and frozen dependencies identify conformance inputs.

**Acceptance criterion:** A different selected SOURCE stales dependent conformance without changing phase.

**Failure/negative behavior:** No title-only equality or stale evidence substitution.

### GW-FR-017-SOURCE-SIGNOFF-BINDING
<!-- order-requirement:GW-FR-017-SOURCE-SIGNOFF-BINDING -->

**Required behavior:** Approval binds exact SOURCE/PLAN/R3 dependency closure and external signed baseline.

**Acceptance criterion:** Identical content under different revisions cannot inherit Approval.

**Failure/negative behavior:** No current head or repository path can replace historical SOURCE.

### GW-FR-018-SOURCE-CONSUMER-CLOSURE
<!-- order-requirement:GW-FR-018-SOURCE-CONSUMER-CLOSURE -->

**Required behavior:** Queue, stage, R3, sign-off, execution and history use one canonical selected SOURCE.

**Acceptance criterion:** Same WorkItem/role/revision and Project attribution trace across all readers.

**Failure/negative behavior:** No second parser or selection writer in shell/daemon/UI.

### GW-FR-019-SOURCE-CLARIFICATION-DURABILITY
<!-- order-requirement:GW-FR-019-SOURCE-CLARIFICATION-DURABILITY -->

**Required behavior:** Material clarification becomes durable only through guarded SOURCE or project authority adoption.

**Acceptance criterion:** Restart reconstructs all accepted intent from canonical sources.

**Failure/negative behavior:** Chat cannot silently amend SOURCE or grant consent.

### GW-FR-096-LIFECYCLE-AUTHORITY-DISPOSITION
<!-- order-requirement:GW-FR-096-LIFECYCLE-AUTHORITY-DISPOSITION -->

**Required behavior:** R2 stores typed LOCAL/REFERENCE/DELTA obligations with stable IDs and selected P3 owners.

**Acceptance criterion:** An unknown key blocks recommendation and command consistently, with or without registration.

**Failure/negative behavior:** No Markdown ledger/table/heading determines acceptance or permanent adoption.

### GW-FR-060-PROJECT-LOCAL-WORKITEM-DOCUMENTATION
<!-- order-requirement:GW-FR-060-PROJECT-LOCAL-WORKITEM-DOCUMENTATION -->

**Required behavior:** Lifecycle SOURCE/R1/R2/DESIGN/PLAN/R3 are installation-local SQLite revisions.

**Acceptance criterion:** Reopen role/revision after restart without lifecycle files.

**Failure/negative behavior:** No repository WorkItem root or dual productive storage.

### GW-FR-061-DETERMINISTIC-WORKITEM-DOCUMENT-LAYOUT
<!-- order-requirement:GW-FR-061-DETERMINISTIC-WORKITEM-DOCUMENT-LAYOUT -->

**Required behavior:** WorkItem, role and immutable revision ID select saved content.

**Acceptance criterion:** History and proposed/current content resolve uniquely without filenames.

**Failure/negative behavior:** No title-derived, model-selected or file-layout identity.

### GW-FR-070-REPOSITORY-LIFECYCLE-DRAFT-REDISCOVERY
<!-- order-requirement:GW-FR-070-REPOSITORY-LIFECYCLE-DRAFT-REDISCOVERY -->

**Required behavior:** Saved and proposed revisions are distinguishable from human-accepted material.

**Acceptance criterion:** Restart reopens drafts without manufacturing stage/Run/Approval.

**Failure/negative behavior:** No repository Markdown rediscovery or implicit adoption.

## 13. Explicit non-goals

This functional extension does not authorize:

- replacing the Order IDEA -> R1 -> R2 -> DESIGN -> PLAN -> R3 -> sign-off -> execution control model with an external tool's lifecycle;
- making WorkItem Markdown the persistence owner of Run/approval/execution state;
- making OpenSpec, Spec Kit, Kiro or BMAD a runtime dependency;
- importing their CLI commands, schemas, templates or directory layouts verbatim;
- arbitrary user-defined WorkItem kinds in v1;
- a generic ticket/backlog system;
- automatic reconstruction of missing approval/run history from files;
- automatic/background Git commits, pushes, pull requests or merges; successor lifecycle Save does not invoke Git, and actual project Git remains separately governed;
- new post-sign-off implementation/testing/review document types where the current signed task, RunEvent and validation evidence contracts already own the semantics.

## 13.1 Downstream implementation boundaries

The P4/P6 implementation must use one typed schema/codec, immutable SQL content and selected heads, one SOURCE-to-stage consumer chain, human-owned decisions and one guarded Save. Verify four kinds, conflict/restart, exact signed history, clean cutover and early Investigation/Audit terminal paths. Retire predecessor discovery after its last independent consumer, without replacing it with another queue source.

## 14. WorkItem title and active-queue management

### 14.1 Direct title edit

The selected SOURCE title is the only meaning owner. Edit title produces one guarded replacement SOURCE revision and preserves other fields. An H1 in Markdown narrative has no machine identity meaning.

### 14.2 Archive/restore

Archive is the existing SQLite WorkItem visibility flag, never deletion or a phase outcome. Show archived reopens the same WorkItem after restart. It neither rewrites history nor creates a repository marker.

### GW-FR-077-DIRECT-WORKITEM-TITLE-EDIT
<!-- order-requirement:GW-FR-077-DIRECT-WORKITEM-TITLE-EDIT -->

**Required behavior:** edit title using one guarded SOURCE revision.
**Acceptance criterion:** restart preserves the selected title and earlier revisions; stale Save refuses.
**Failure/negative behavior:** no repository H1 edit or independent title writer.

### GW-FR-078-PORTABLE-WORKITEM-ARCHIVE
<!-- order-requirement:GW-FR-078-PORTABLE-WORKITEM-ARCHIVE -->

**Required behavior:** archive/restore active work using the existing WorkItem archive flag.
**Acceptance criterion:** identity, history and restart persistence survive either action.
**Failure/negative behavior:** no deletion, new lifecycle state or repository marker.

## 15. Human-authored SOURCE and controlled metadata

One canonical typed SOURCE carries system-owned ID, project, schema, concerns and immutable origin alongside operator-authored title and exact Markdown request. Normal editing emphasizes the human body; technical inspection can show the complete admitted SOURCE. A body Save preserves metadata absent a separately authorized controlled change; historical revisions remain immutable.

### GW-FR-087-WORKITEM-AUTHORING-OWNERSHIP
<!-- order-requirement:GW-FR-087-WORKITEM-AUTHORING-OWNERSHIP -->

**Required behavior:** keep system-controlled fields distinct from human Markdown while persisting one canonical SOURCE.
**Acceptance criterion:** the operator edits narrative without changing process identifiers; controlled metadata changes are explicit.
**Failure/negative behavior:** no browser-only metadata store or free-text process keys.

### GW-FR-088-WORKITEM-METADATA-PRESERVATION
<!-- order-requirement:GW-FR-088-WORKITEM-METADATA-PRESERVATION -->

**Required behavior:** narrative Save preserves current SOURCE identity and metadata except explicit permitted changes.
**Acceptance criterion:** same metadata and intended new text read back in a new immutable revision.
**Failure/negative behavior:** prose edits cannot regenerate WorkItem ID or remap Project.

