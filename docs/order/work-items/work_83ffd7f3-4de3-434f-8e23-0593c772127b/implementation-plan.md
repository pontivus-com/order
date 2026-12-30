<!-- Order template: change-plan-v2; authority: GW-DOC-LIFECYCLE-CONTEXT-V2, GW-DOC-CANONICAL-CONTRACTS-V2, GW-DOC-SPECIFICATION-STANDARD-V2, GW-DOC-LIFECYCLE-CONTEXT, GW-DOC-CANONICAL-CONTRACTS, GW-DOC-SPECIFICATION-STANDARD, GW-DOC-TECHNICAL-ARCHITECTURE, GW-DOC-TECHNICAL-DECISIONS, GW-DOC-VALIDATION-STANDARD, GW-DOC-AGENT-OPERATING-RULES, GW-DOC-MINIMUM-CHANGE, GW-DOC-SYSTEMS-GOVERNANCE-PYRAMID-V1, GW-DOC-SYSTEM-BRIEF, GW-DOC-PRODUCT-IDENTITY, GW-DOC-WORK-ITEM-DOCUMENT-SYSTEM, GW-DOC-MARKDOWN-WORKBENCH, GW-DOC-WORK-LIFECYCLE, GW-DOC-WORKBENCH-UX, GW-DOC-INSTALLATION-READINESS, GW-DOC-WORKBENCH-COMPONENT-ARCHITECTURE, GW-DOC-OPENCODE-INTEGRATION-V1, GW-DOC-EXECUTION-CONTROL-PLANE, GW-FR-009-PORTABLE-WORK-ITEM-SOURCE, GW-FR-013-PORTABLE-QUEUE-RECONCILIATION, GW-FR-060-PROJECT-LOCAL-WORKITEM-DOCUMENTATION, GW-FR-061-DETERMINISTIC-WORKITEM-DOCUMENT-LAYOUT, GW-FR-070-REPOSITORY-LIFECYCLE-DRAFT-REDISCOVERY, GW-FR-078-PORTABLE-WORKITEM-ARCHIVE, GW-FR-077-DIRECT-WORKITEM-TITLE-EDIT, GW-FR-011-VERSIONED-AUTHORING-SCHEMAS, GW-FR-096-LIFECYCLE-AUTHORITY-DISPOSITION, GW-FR-097-STAGE-CONFORMANCE-OUTPUT-CLOSURE, GW-FR-098-READINESS-AUTHORITY-TOPOLOGY-REVIEW, GW-FR-207-PROPOSAL-AUTHORITY-BOUNDARY, GW-FR-017-SOURCE-SIGNOFF-BINDING, GW-FR-212-APPROVAL-PURITY-AND-CURRENTNESS, GW-FR-003-DURABLE-BOUNDED-EXECUTION, GW-FR-004-INDEPENDENT-VALIDATION, GW-FR-001-GOVERNED-LIFECYCLE, GW-FR-065-EXACT-SOURCE-MARKDOWN-EDITOR, GW-FR-226-WORKFLOW-CRITICAL-FEEDBACK, GW-FR-062-EXPLICIT-DOCUMENTATION-GIT-SAVE, GW-FR-063-DOCUMENTATION-GIT-STATUS, GW-FR-071-DOCUMENTATION-GIT-ELIGIBILITY, GW-FR-082-REPOSITORY-AND-DOCUMENT-CONTINUITY, GW-FR-093-DOCUMENT-ROOT-MIGRATION-SAFETY -->
# SQLite lifecycle revisions from intake to verified completion

**Unsigned implementation plan for Order 0.6.0** · [Work request](work-request.md) · [Requirements](requirements.md) · [Solution design](solution-design.md) · [Readiness](readiness-review.md)

## Exact task units/dependencies/objectives

**Dispatch withheld.** Follow the [solution design meta-plan](solution-design.md#solution-design-meta-plan) starting with [R1 Research](research.md#current-stateabsence). T01–T35, specialist roles, paths, proof groups and the cumulative candidate are provisional forecasts. They do not define the scope of Research or establish that a refactor is necessary.

After design review, derive the minimum delivery work from the [accepted AS IS → TO BE differences](solution-design/architecture-differences.md). For each proposed change cite the R1 evidence, R2 obligation and reviewed design decision. Remove unsupported steps, combine duplicate work, retain preservation checks for unchanged behavior and revise dependencies, assignments and verification together. Complete the [minimum-change forecast](#minimum-change-forecast) before A4. The [adoption decisions](solution-design.md#decisions-required-before-implementation) precede implementation.

| Task | Depends on | Action and evidence required to close |
|---|---|---|
| A1 | Work request | Submit the P2 row for adoption with [clean cutover](solution-design.md#clean-cutover) and snapshot recovery. Require the adopted product edition before proceeding. |
| A2 | A1 | Apply the [R2 ledger](requirements.md#functional-authority-disposition-ledger) at the three P3 owner groups. Replace DELTA obligations, preserve REFERENCE obligations and verify human acceptance of the exact Requirements revision. |
| A3 | A2 | Apply the P4 boundaries including replacement of mandatory converter distribution in §§7 and 33.5. Record the [P5 dispositions](solution-design.md#p5-decision-scope) and adopt the P6 projections including [baseline proof](solution-design.md#approval-identity-and-replay). Verify editions, supersession and manifest bindings together. |
| A4 | A3, reviewed SD01–SD13, minimum-change forecast and [V01–V04](#verification-preparation) | Require adopted authority, explicit delivery scope, the [proof bindings](#verification-contract) and [independent R3 review](readiness-review/minimality-review.md) of the exact package in both directions. Reject any missing target, unsupported effect or authority mismatch before sign-off. |

The coordinator tracks A1–A4 with the named owners. After sign-off, one cumulative candidate contains all implementation steps. Specialist assignments share that candidate under exclusive path custody. They create no separate execution tasks, approval rights or verification exemptions.

| planTaskId | independent on Approval.baselineCommit | task-local refs/concern scope | ordering-only dependsOn + rationale | physical forecast + semantic owner/effect boundary | independent gateIds/validation + safe overlap |
|---|---|---|---|---|---|
| SQLITE-LIFECYCLE | Yes, on the adopted and signed baseline | R01–R24 across core, foundation, shell, daemon and UI | None. All changes share the storage contract. | [T01–T35](#execution-waves) in one candidate with [exclusive custody](#assignment-and-file-custody). Exclude signed verification inputs. | [Verification contract](#verification-contract). No concurrent candidate. |

## Requirement/design traceability

I1–I9 group [acceptance evidence](#verification-contract). The After column governs integration of each group. The [engineering steps](#execution-waves) govern work within and across groups. Exclude legacy document imports, compatibility readers, new correction permissions, unrelated account changes and delivery automation.

| Step | After | Design and implementation objective | Completion observation |
|---|---|---|---|
| I1 | A4 and sign-off | [Schema](solution-design.md#candidate-schema-and-identity) · Implement the six specified variants, identity rules and canonical encoding in core. Derive provider and editor choices from them. | All four kinds select the correct route. Invalid versions, duplicate members and foreign references fail. Narrative formatting cannot affect control decisions. |
| I2 | I1 | [Storage](solution-design.md#sqlite-revision-ownership) · Implement immutable content, frozen dependencies, selected heads and transactional writes in the SQLite shell under daemon custody. | Competing saves admit one winner. Restart preserves selections. Attempts to change retained bytes or edges fail. |
| I3 | I2 | [Intake and editing](solution-design.md#create-edit-and-select) · Replace discovery, title, archive, source observation, save and proposal handling. Bind authenticated reads, provider turns and feedback to the admitted revisions. | A clone creates no queue. Reopen, return, cancellation and stale drafts preserve identity. Investigation and Audit terminate without delivery outputs. |
| I4 | I3 | [R2](solution-design.md#r2) through [PLAN](solution-design.md#plan) · Connect authority selection, registration, DESIGN coverage and signed task decoding to the same stage inputs. Integrate shared task validation with stage settlement before I5. | The incident's 20 keys resolve. An invalid amendment, stale edition, omitted obligation or incorrect task binding fails at its owner. Selected and proposed revisions use the same validator. |
| I5 | I4 | [Readiness](solution-design.md#r3) and [publication](solution-design.md#publication-and-interruption) · Integrate complete checks, citations, owner eligibility, guarded decisions, prospective revalidation and interrupted publication recovery. | External findings remain visible. Stale consent changes nothing. Recovery selects the entire authorized set once and starts one reassessment. |
| I6 | I5 | [Approval](solution-design.md#approval-identity-and-replay) through [terminal inspection](solution-design.md#sign-off-execution-and-terminal-evidence) · Bind the reviewed graph and repository baseline. Load signed tasks and follow proof through independent validation and QA. | Wrong baselines and substituted revisions fail. Later drafts cannot change signed work. No-op, mixed and incomplete candidates settle only as authorized. |
| I7 | I5 for review actions, I6 for Approval display, S8 settings interface for project controls | [Workbench](solution-design.md#failure-behavior) · Replace lifecycle Git controls and local parsing with structured edits, comparisons, revision-bound observations and action-specific refusals. | Pending refresh, failed polling and out-of-order responses preserve the settled refusal and never enable a stale action. Unsaved local changes survive conflicts. |
| I8 | I2 for storage compatibility, I6 for signed restore, I7 for final packaging | [Cutover and recovery](solution-design.md#clean-cutover) · Align installer, project configuration, manifest and packaged assets. Retire conversion paths and verify consistent backup and isolated restore. | Incompatible state stays untouched. Missing evidence blocks affected work. Restoration preserves approved history without replaying an uncertain effect. |
| I9 | Integrated I1–I8 | [Validation](solution-design.md#validation-obligations) · Review the integrated candidate against the signed criteria, exclusions and adopted decisions. | Independent review confirms the required results on the exact candidate and the removal of retired runtime paths. Missing or stale proof blocks completion. |

### Assignment and file custody

The coordinator keeps the complete package, accepted baseline, current diff and checkpoint results. Use one checkout under `GW-DOC-AGENT-OPERATING-RULES`. Only the coordinator stages, commits and publishes. Assignments describe responsibilities. Reuse the same worker across related steps or execute serially when a handoff would cost more than the work.

Each worker performs the mandatory authority reads and resolves its signed references. The scoped December 9 exception does not apply. Section numbers refer to `GW-DOC-CANONICAL-CONTRACTS`. Read the assigned design, requirement and proof rows and their dependencies. The coordinator uses this forecast to allocate the [consumers](solution-design.md#canonical-owneraffected-boundaries). A listed file may only need preservation evidence. Before A4 specify each change, retirement or preservation and the exact paths for any same-layer split. Names below are relative to `src/` with `.ts` implied unless qualified. One worker can cover several roles.

| Lead | Design inputs and dependencies | Path custody forecast |
|---|---|---|
| Coordinator | SD02, SD13, §§14, 18–19. Integrate shell, command and observation inputs. | `daemon/{coordinator,server,runtime}`. Prepare manifest bindings separately before signing. |
| S1 contracts | SD01, SD03–SD04, §§2–5, 31–32, 34–37 | `core/{contracts,canonical,work-item-source,markdown-blocks}`. Preserve classification and independent Markdown rendering. |
| S2 authority | SD03, SD06, §§5–6, 14, 25–26, 39. Consume S1 identities. | `core/{governance,authority-selection}`, `daemon/{authority,authority-reconciliation,registration}`, `shell/{authority-bytes,authority-catalog,registration}` |
| S3 persistence | SD05, SD12, §§4–5, 12, 15–17, 39. Supply graph reads and conditional writes. | `shell/{sqlite,runtime}`. Preserve evidence isolation. S8 owns installer custody. |
| S4 authoring | SD07, §§10–14, 17–18, 21, 25. Consume S2 selection and S3 writes. | `core/{lifecycle,stage-admission,workflow-observation}`, `daemon/{work-item-source,source-observation,artifact-commands,work-item-documentation,stage,stage-save,stage-currentness,stage-settlement,proposal-publication,run-history}`, `shell/{work-item-source,proposal-patch}`. Preserve repository patches. |
| S5 provider and Readiness | SD08, SD10, §§10–13, 17–18, 21, 25, 37. Consume S4 admission and S6 task validation. | `core/{provider-contract,agent-instructions}`, `shell/opencode-turn`, `daemon/{stage-prompt,stage-feedback,run-evidence,instruction-binding}`, root `resources/{agent-instructions,agent-skill-library}.json`. Receive the shared review paths at T19. |
| S6 execution | SD09, §§5–10, 13, 21, 23, 37–40. Supply shared task validation before Readiness. | `core/{execution,candidate-verification}`, `daemon/{approval-authority,execution,execution-actions,execution-turn,execution-settlement,candidate-proof,validation,qa-settlement}`, `shell/opencode`. Preserve workspace isolation and operation receipts. |
| S7 workbench | SD11, §§18–19, 27–28, 34–35 and `GW-DOC-WORKBENCH-COMPONENT-ARCHITECTURE`. Consume daemon facts and S8 settings. | Root `ui/src/` modules for T25–T31 listed below. Preserve raw evidence access, instruction editing, account settings and unrelated primitives. |
| S8 installation | SD12, §§14–16, 22, 32, 35, 39 and `GW-DOC-INSTALLATION-READINESS`. Consume S3 snapshots and S6 replay. | `daemon/{settings,settings-readiness}`, `shell/{documentation-git,project,project-config,setup,installer-database}`, `installer/legacy-codecs` and [I8 replacements](#required-deletionsreplacements). Preserve unrelated setup, identity and rollback behavior. |

### Execution waves

These are proposed internal steps of one candidate. Before A4 bind each row to its reviewed SD passages, R2 owner keys, exact inputs, authorized changes and exclusions, acceptance observations, proof targets and receiving consumer. Use the [checkpoints](#module-ownershipdecomposition-constraints-and-architecture-feedback-checkpoints) for integration. Parallel work requires satisfied prerequisites, stable interfaces and disjoint grants. The lead coordinates the result. Each path stays with its named writer until a recorded handoff.

Track each T step by its ID in the [handoff](#context-and-handoff) and [completion evidence](#completion-evidence). A step remains open until the coordinator verifies its output, proof and handoff on the same inputs. Reopen dependent steps when a changed input invalidates their evidence. T35 requires an independent disposition. The IDs are local planning references only.

| Step · lead | Requires | Deliverable and handoff | Evidence group |
|---|---|---|---|
| T01 · S1 | A4 and sign-off | Establish canonical types and lossless decoding for all admission boundaries. | I1 |
| T02 · S1 | T01 | Close ArtifactRef variants and exclude impossible origin fields. | I1 |
| T03 · S1 | T02 | Supply identity, ordering, equality and signed projections to S2 and S6. | I1 |
| T04 · S1 | T01 | Define the six role schemas and route-specific choices for providers and editors. | I1 |
| T05 · S2 | T01 | Bind permanent declarations and Order pins independently of templates. S1 retires the corresponding extraction logic. | I4 |
| T06 · S2 | T03–T05 | Supply pure selection, closure and freshness rules to storage and workflow callers. | I2, I4 |
| T07 · S8 | T02 | Separate repository identity repair and rollback from lifecycle Git operations. | I8 |
| T08 · S3 | T03–T04 | Persist immutable content and seal dependency edges transactionally. | I2 |
| T09 · S3 | T06, T08 | Supply consistent reads and conditional head changes under daemon custody. | I2 |
| T10 · S2 | T06–T09 | Acquire exact revisions, current or committed project bytes and retained Order ranges by purpose. | I2, I6 |
| T11 · S8 | T08 | Enforce current schema checks before writable activation. Release the settings contract to S7. | I8 |
| T12 · S3 | T09–T11 | Capture consistent snapshots and verify isolated integrity and evidence custody. S8 integrates signed restore at T34. | I8 |
| T13 · S4 | T09, I3 entry check | Replace discovery with creation, queue selection, source edit, title, archive and provenance operations. | I3 |
| T14 · S2 | T10, T13 | Resolve applicability, editions, independent registration and revision-bound stage context. | I4 |
| T15 · S4 | T14 | Centralize currentness and admission. S6 supplies `validateTaskDefinitions` for selected and prospective R2, DESIGN and PLAN. S4 connects proposal review, PLAN conformance, repair preview and delivery. | I4 |
| T16 · S4 | T10, T15 | Separate database publication from guarded external effects. Preserve registration and candidate path safety. | I3, I5 |
| T17 · S4 | T16 | Bind Save, retirement, exact draft discard and interruption recovery to the guarded selection. | I3 |
| T18 · S5 | T04, T14–T15 | Integrate typed provider input, response framing and event replay. Hand the resource requirements to S8. | I3, I4 |
| T19 · S5 | T17–T18, I5 entry check | Receive `core/stage-admission` and `daemon/{stage,stage-settlement,proposal-publication}` from S4. Integrate findings, consent, prospective revalidation and recovery. | I5 |
| T20 · S6 | T10, T19, I6 entry check | Separate prospective review, signing, historical replay and current eligibility. | I6 |
| T21 · S6 | T20 | Reconstruct signed definitions from approved SOURCE and PLAN with exact task membership. | I6 |
| T22 · S6 | T21 | Use one repository protection selection for builder, reviewer, OpenCode and validation. | I6 |
| T23 · S6 | T22 | Bind candidate proof, validation, independent review and QA settlement to signed membership. | I6 |
| T24 · S6 | T23 | Verify terminal outcomes and release historical inspection and replay inputs to S7 and S8. | I6 |
| T25 · Coordinator | T09, T15 | Bind commands and observations to revision, sequence and action. S7 consumes these in `http`, `query-keys`, `useWorkItemCommands` and `useWorkItemObservation`. | I7 |
| T26 · S7 | T04, T17, T25 | Preserve exact narrative and dirty edits in `DocumentWorkspace`, `MarkdownSourceEditor` and `WorkItemWorkspace`. | I7 |
| T27 · S7 | T13, T25 | Replace path selection in `app`, `CreateWorkItem`, `WorkItemQueue`, `WorkItemContext`, `PreSignoffStageWorkspace` and `workbench-presentation`. | I7 |
| T28 · S7 | T19, T25 | Bind `DocumentChangeView`, `document-change-presentation`, `ProposalReview` and `ReadinessWorkspace` to admitted comparisons and findings. Preserve repository diffs. | I7 |
| T29 · S7 | T28 | Bind `ActivityWorkspace`, `ActivityComposer` and T25 observations to settled eligibility through refresh, failure and reordering. | I7 |
| T30 · S7 | T24, T27 | Adapt `SignoffReview`, `AcceptanceWorkspace`, `ExecutionWorkspace`, `TerminalResult`, `EvidenceViewer` and `run-event-presentation` to admitted evidence. | I7 |
| T31 · S8 | T07, T11, T26–T27 | Retire root migration and lifecycle Git commands. S7 removes corresponding controls in `documentation-git`, `RepositorySettings`, `settings-queries` and `WorkItemWorkspace`. | I7, I8 |
| T32 · S8 | T01–T31, V04 | Confirm all consumers released. Remove retired readers, converters, codecs and obsolete packaging dependencies together. | I8 |
| T33 · S8 | T32 | Integrate S5 instruction resources and S2 catalog inputs into current-only distribution. | I8 |
| T34 · S8 | T12, T24, T33 | Verify setup, activation, complete and incomplete restore, rollback and packaged contents. | I8 |
| T35 · Independent reviewer | T01–T34, I9 entry check | Review the frozen candidate, original authorities, proof and exclusions. Perform the [diff reduction review](implementation-plan/diff-reduction-review.md) against the baseline and forecast. Report findings without editing. Return defects to their owners and repeat affected checks and review on changed inputs. | I9 |

### Context and handoff

Dispatch only the assignment row, pinned input identities, exact writable subset, read-only dependencies, next checkpoint and proof references. Reuse unchanged context in the same session. Send changed references and invalidated results on resumption. Avoid forwarding conversation history, full diffs or duplicate architecture summaries. Independent review always uses original material.

Return changed paths, covered requirement IDs, interface changes or deviations, check results with evidence locations, and blockers. For a transfer the outgoing writer stops, identifies the exact file state and reports remaining obligations. The coordinator verifies the diff, records release and grants the next writer that state before edits resume. All other paths remain read-only. A changed input, disputed path or unstable interface pauses its consumers until the coordinator rechecks dependencies and reissues the assignment. Only the coordinator may extend a path grant within signed scope. Return semantic changes to Design. No assignment authorizes test edits, extra verification runs or a second checkout.

## Module ownership/decomposition constraints and architecture-feedback checkpoints

Use the [layer responsibilities](solution-design.md#technical-requirementsarchitecture). Review the actual diff and compiler-resolved dependencies against the adopted decisions at each checkpoint. Record evidence before starting the dependent step. Stop on missing proof or a boundary violation. Return changes in semantic ownership or missing contracts to Design.

| Before | Required evidence from the preceding steps |
|---|---|
| I3 | At the I1–I2 storage boundary show one schema owner, immutable content and edges, rollback on failure and rejection of late edges. Two conditional writes against one head yield one committed replacement. No editor or daemon Save command is needed here. |
| I5 | Trace all four settlement calls to the I4 validator without lifecycle file reads. At the validator boundary prove that REVIEW accepts an otherwise valid empty block, DELIVERY rejects it, and stale revisions or missing coverage fail. Full repair settlement follows in I5. |
| I6 | At the core and daemon boundaries prove guarded Save conflicts, formatting-independent R2 admission, rejection of stale repair consent and exactly one authorized reassessment after recovery. Browser evidence follows I7. |
| I9 | On integrated I1–I8 demonstrate signed task reconstruction, stable refusal feedback through refresh, stale action rejection, guarded settings and verified restore. Confirm incompatible state stays untouched and release media exclude converters. Freeze this candidate for independent I9 verification. |

### Verification preparation

These prerequisites belong to the baseline before A4. None authorizes a test edit or a change to signed inputs. SD13 defines what requires proof. V01–V04 establish the actual proof bindings.

| Step | Owner and prerequisite | Closure evidence |
|---|---|---|
| V01 | Coordinator after A2 | Map each accepted R2 key to the [required observations](#verification-contract), exact test identity, independent oracle and relevant architecture checkpoint. |
| V02 | Verification owner after V01 | Record authorized dispositions for the complete fixture chain and every affected case. Separate reusable inputs from tests scheduled for retirement. Preserve independent behavior such as `r3-delivery-boundary`. |
| V03 | Manifest owner after A3 and V02 | Establish authorized proof material and register the four missing targets. Retire converter-only verification after releasing its consumers. Keep the baseline buildable and preserve strict test inclusion. |
| V04 | Coordinator after V03 | Resolve the full PLAN and R3 material set at the proposed baseline. Prove the candidate surface is disjoint from signed authority, manifest and verification material. If the baseline cannot support that separation, return the transition to PLAN before signing. |

## Expected production and test/validation surface

At the [inventory baseline](solution-design.md#canonical-owneraffected-boundaries), `src/daemon/authority.ts` selects verification material across all manifest gates for PLAN and R3. The 50 gates name 14 test or fixture files plus `bun.lock` and `package.json`. The approval gates protect the shared UI fixture even where its own gate lists no material. V04 must check the actual closure again after registration.

The compiler-resolved test graph reaches 22 other files from `external-opencode-api.ts`, 20 from `workflow-browser-journey.test.ts`, 13 from `stage-readiness-repair.test.ts` and eight from `convert-work-items.test.ts` through `workflow-r3-repair-review.test.ts`. These sets overlap. V02 covers provider framing, native journey setup, revision-based repair, registration, publication recovery and historical approval fixtures. Trace each selected case separately. Shared imports alone do not establish a failed assertion. The following direct retirement dependencies require separate authorization under `GW-DOC-AGENT-OPERATING-RULES` before T32.

| Current test and manifest gate | Required disposition before removing its dependency |
|---|---|
| `tests/convert-work-items.test.ts` · R3-CONVERSION · `r3-conversion` | Release the imported review fixture in the UI consumer first. Retire the converter-specific test and gate during verification preparation. Preserve predecessor evidence outside the runtime. |
| `tests/readiness-instruction-adoption.test.ts` · R3-INSTRUCTION-ADOPTION · `r3-instruction-adoption` | Remove the legacy installation dependency. Verify current instruction installation and preservation of valid custom settings. Refuse stale configuration writes without modification. |
| `tests/workflow-r3-repair-review.test.ts` · R3-RP-READINESS-UI · `r3-rp-readiness-ui` | Replace converted review setup and Markdown assertions with a native review. Prove exactly one consent, receipt and reassessment and the selected R3 revision after Advance. |
| Same file · R3-RP-APPROVAL-UI · `r3-rp-approval-ui` | Replace lifecycle Git staging and file mutation with revision selection. Prove pending effects withhold sign-off and changing the reviewed revision invalidates eligibility. |

## Required deletions/replacements

I2–I3 replace path-backed lifecycle storage and reconciliation. I4–I5 replace decision parsing from Markdown and lifecycle file publication. I6–I7 replace lifecycle Git reconstruction, staging and duplicate browser admission. Remove remaining dependencies only after their consumers have moved. Preserve permanent project authority processing, unrelated installation safeguards and historical evidence.

I8 removes `scripts/convert-work-items.ts` and the predecessor conversion entry in `src/installer/legacy-conversion.ts` after moving current-only configuration handling to its installation owner. Remove the converter invocation and offline path from `src/installer.ts`, both tool entries from `src/installer/layout.ts` and both build inputs from `scripts/build-application.ts`. Replace the required converter checks in `scripts/package-release.ts` and `scripts/verify-release.ts` with rejection of either converter entry and preservation of application and installer integrity checks. Remove obsolete codec and installer database paths used solely for conversion. Keep the current installer tools entry and full TypeScript test inclusion.

S8 removes the retired document export from `scripts/installer-tools.ts` and aligns `scripts/application-files.ts` and `scripts/generate-authority-catalog.ts` with S2 and S5. Remove root configuration from `pontivus-order.toml.example` and offline conversion guidance from `README.md`. Retain the supported setup entry point.

## Completion evidence

Use the [implementation evidence procedure](implementation-plan/implementation-evidence.md) at the existing checkpoints. Attach the actual changed surface, verification results, independent review and unresolved issues to the existing evidence streams. Demonstrate the [bidirectional trace](solution-design.md#follow-one-obligation-in-both-directions) from an approved criterion to terminal evidence and back. Include interrupted recovery and both terminal research routes.

## Minimum-change forecast

The provisional forecast includes a new SQLite schema, revised artifact and transport contracts, and removal of lifecycle path configuration. Reuse existing runtime dependencies, writer, decision streams and verification owners. No new service, migration utility, dual storage, provider access to SQLite or alternative task model.

Before A4 use the [forecast method](implementation-plan/minimum-change-forecast.md) to record the expected additions, modifications, deletions, net change and complexity effects here against the reviewed R1 baseline. The affected scope and expected savings are still unmeasured. Explain necessary increases and remove avoidable scope before presenting the package for review.

## Verification contract

For delivery bind each row's R2 owner key as the acceptance reference on `SQLITE-LIFECYCLE` under `GW-DOC-CANONICAL-CONTRACTS` §§37.4, 38.1 and 40. Use GATE targets only. No shared operation is requested. The identifiers below name required proof, including current checks that must be adapted before use. The four targets marked proposed have no current manifest entry. Their absence blocks delegation.

| R2 IDs | Steps | Required gate IDs | Evidence on the exact candidate |
|---|---|---|---|
| R01–R08 | I1–I3 | `sqlite-revisions` (proposed) | All four routes, title and archive, restart, competing saves, foreign IDs, malformed content, frozen edges and identical text under changed inputs. |
| R09 | I4 | `r2-intent-trace`, `r3-registration`, `r3-registration-recovery` | Exact key admission with and without registration, wrong editions and amendments refused, authorized registration recovered once. |
| R10–R12 | I3–I5 and I7 | `r3-response-encoding`, `r3-document-review`, `r3-delivery-boundary`, `r3-rp-consent`, `r3-rp-settlement`, `r3-rp-recovery`, `r3-rp-readiness-ui` | Distinguish review from delivery. Reject missing subjects and stale consent. Retain nonrepairable findings. Prove complete prospective revalidation, interrupted settlement and one reassessment. Verify browser actions after I7. |
| R13–R14 | I6 and I7 | `approval-package-membership`, `approval-prereq-baseline`, `approval-signed-history`, `r3-rp-approval-ui` | Match pinned bytes for null and prior commit provenance. Reject changed bytes, remapping and equal-digest revision substitution. Replay against the approved graph after later edits. Verify sign-off presentation after I7. |
| R15–R17 | I3, I6 | `sqlite-terminal-evidence` (proposed) | Prove early terminal routes, signed task reconstruction, criterion-specific independent review, bounded recovery, no-op settlement and complete QA membership. |
| R18–R22 | I3, I7 | `sqlite-workbench` (proposed) | Preserve dirty fields and literal narrative. Observe refusal through first failure, pending refresh and superseded responses. Reject stale dispatch and distinguish REVIEW from REPAIR. |
| R23–R24 | I7 and I8 | `sqlite-cutover` (proposed), `r3-instruction-adoption` | Prove fresh setup without document-root settings, rejection of incompatible state without writes, consistent restore, incomplete evidence refusal and absence of converter entries from release media. |

The step column identifies implementation coverage. Apply the [checkpoint schedule](#module-ownershipdecomposition-constraints-and-architecture-feedback-checkpoints) to partial evidence. For example, `r3-delivery-boundary` exercises the delivery rule alone. It cannot prove the REVIEW path or settlement. Defer every browser-dependent gate, including `r3-document-review`, until I7 integration.

At I9 require `typecheck` and `build` plus all behavioral results above, independent semantic review and the actual scope audit. Apply `GW-DOC-VALIDATION-STANDARD` and `GW-DOC-MINIMUM-CHANGE`. Require selected manifest commands, material bindings and authorized literal oracles for the stated outcomes before signing. A matching gate name or a prior Markdown-based result supplies no evidence for a changed criterion.

## Canonical order-tasks block

The current request covers design and planning only. Under `GW-DOC-CANONICAL-CONTRACTS` §37.4 this draft delegates no execution. A delivery revision requires accepted scope and concrete proof bindings before sign-off.

```order-tasks
{"version":1,"tasks":[]}
```
