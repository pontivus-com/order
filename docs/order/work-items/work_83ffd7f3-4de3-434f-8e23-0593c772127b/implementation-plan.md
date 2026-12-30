<!-- Order template: change-plan-v2; authority: GW-DOC-LIFECYCLE-CONTEXT-V2, GW-DOC-CANONICAL-CONTRACTS-V2, GW-DOC-SPECIFICATION-STANDARD-V2, GW-DOC-LIFECYCLE-CONTEXT, GW-DOC-CANONICAL-CONTRACTS, GW-DOC-SPECIFICATION-STANDARD, GW-DOC-TECHNICAL-ARCHITECTURE, GW-DOC-TECHNICAL-DECISIONS, GW-DOC-VALIDATION-STANDARD, GW-DOC-AGENT-OPERATING-RULES, GW-DOC-MINIMUM-CHANGE, GW-DOC-SYSTEMS-GOVERNANCE-PYRAMID-V1, GW-DOC-SYSTEM-BRIEF, GW-DOC-PRODUCT-IDENTITY, GW-DOC-WORK-ITEM-DOCUMENT-SYSTEM, GW-DOC-MARKDOWN-WORKBENCH, GW-DOC-WORK-LIFECYCLE, GW-DOC-WORKBENCH-UX, GW-DOC-INSTALLATION-READINESS, GW-DOC-WORKBENCH-COMPONENT-ARCHITECTURE, GW-DOC-OPENCODE-INTEGRATION-V1, GW-DOC-EXECUTION-CONTROL-PLANE, GW-FR-009-PORTABLE-WORK-ITEM-SOURCE, GW-FR-013-PORTABLE-QUEUE-RECONCILIATION, GW-FR-060-PROJECT-LOCAL-WORKITEM-DOCUMENTATION, GW-FR-061-DETERMINISTIC-WORKITEM-DOCUMENT-LAYOUT, GW-FR-070-REPOSITORY-LIFECYCLE-DRAFT-REDISCOVERY, GW-FR-078-PORTABLE-WORKITEM-ARCHIVE, GW-FR-077-DIRECT-WORKITEM-TITLE-EDIT, GW-FR-011-VERSIONED-AUTHORING-SCHEMAS, GW-FR-096-LIFECYCLE-AUTHORITY-DISPOSITION, GW-FR-097-STAGE-CONFORMANCE-OUTPUT-CLOSURE, GW-FR-098-READINESS-AUTHORITY-TOPOLOGY-REVIEW, GW-FR-207-PROPOSAL-AUTHORITY-BOUNDARY, GW-FR-017-SOURCE-SIGNOFF-BINDING, GW-FR-212-APPROVAL-PURITY-AND-CURRENTNESS, GW-FR-003-DURABLE-BOUNDED-EXECUTION, GW-FR-004-INDEPENDENT-VALIDATION, GW-FR-001-GOVERNED-LIFECYCLE, GW-FR-065-EXACT-SOURCE-MARKDOWN-EDITOR, GW-FR-226-WORKFLOW-CRITICAL-FEEDBACK, GW-FR-062-EXPLICIT-DOCUMENTATION-GIT-SAVE, GW-FR-063-DOCUMENTATION-GIT-STATUS, GW-FR-071-DOCUMENTATION-GIT-ELIGIBILITY, GW-FR-082-REPOSITORY-AND-DOCUMENT-CONTINUITY, GW-FR-093-DOCUMENT-ROOT-MIGRATION-SAFETY -->
# SQLite lifecycle revisions from intake to verified completion

**Unsigned implementation plan for Order 0.6.0** · [Work request](work-request.md) · [Requirements](requirements.md) · [Solution design](solution-design.md) · [Readiness](readiness-review.md)

## Exact task units/dependencies/objectives

The [adoption decisions](solution-design.md#decisions-required-before-implementation) precede implementation. Complete these tasks with their respective owners.

| Task | Depends on | Action and evidence required to close |
|---|---|---|
| A1 | Work request | Submit the P2 row for adoption with [clean cutover](solution-design.md#clean-cutover) and snapshot recovery. Require the adopted product edition before proceeding. |
| A2 | A1 | Apply the [R2 ledger](requirements.md#functional-authority-disposition-ledger) at the three P3 owner groups. Replace DELTA obligations, preserve REFERENCE obligations and verify human acceptance of the exact Requirements revision. |
| A3 | A2 | Apply the P4 boundaries including replacement of mandatory converter distribution in §§7 and 33.5. Record the [P5 dispositions](solution-design.md#p5-decision-scope) and adopt the P6 projections including [baseline proof](solution-design.md#approval-identity-and-replay). Verify editions, supersession and manifest bindings together. |
| A4 | A3 | Require adopted authority, explicit delivery scope, the [proof bindings](#verification-contract) and independent P1–P7 review of the exact package in both directions. Reject any missing target, unsupported effect or authority mismatch before sign-off. |

The coordinator tracks A1–A4 with the named owners. After sign-off, one cumulative candidate contains all implementation steps. Specialist assignments share that candidate under exclusive path custody. They create no separate execution tasks, approval rights or verification exemptions.

| planTaskId | independent on Approval.baselineCommit | task-local refs/concern scope | ordering-only dependsOn + rationale | physical forecast + semantic owner/effect boundary | independent gateIds/validation + safe overlap |
|---|---|---|---|---|---|
| SQLITE-LIFECYCLE | Yes, on the adopted and signed baseline | R01–R24 across core, foundation, shell, daemon and UI | None. All changes share the storage contract. | I1–I9 in one candidate, limited to the [consumer inventory](solution-design.md#canonical-owneraffected-boundaries) and I8 allocations below | [Verification contract](#verification-contract). No concurrent candidate. |

## Requirement/design traceability

The [verification contract](#verification-contract) maps R2 IDs to the steps. The After column governs completion and integration. Only the [execution waves](#execution-waves) below permit earlier work on independent portions. Exclude legacy document imports, compatibility readers, new correction permissions, unrelated account changes and delivery automation.

| Step | After | Design and implementation objective | Completion observation |
|---|---|---|---|
| I1 | A4 and sign-off | [Schema](solution-design.md#candidate-schema-and-identity) · Implement the six specified variants, identity rules and canonical encoding in core. Derive provider and editor choices from them. | All four kinds select the correct route. Invalid versions, duplicate members and foreign references fail. Narrative formatting cannot affect control decisions. |
| I2 | I1 | [Storage](solution-design.md#sqlite-revision-ownership) · Implement immutable content, frozen dependencies, selected heads and transactional writes in the SQLite shell under daemon custody. | Competing saves admit one winner. Restart preserves selections. Attempts to change retained bytes or edges fail. |
| I3 | I2 | [Intake and editing](solution-design.md#create-edit-and-select) · Replace discovery, title, archive, source observation, save and proposal handling. Bind authenticated reads, provider turns and feedback to the admitted revisions. | A clone creates no queue. Reopen, return, cancellation and stale drafts preserve identity. Investigation and Audit terminate without delivery outputs. |
| I4 | I3 | [R2](solution-design.md#r2) through [PLAN](solution-design.md#plan) · Connect authority selection, registration, DESIGN coverage and signed task decoding to the same stage inputs. Integrate shared task validation with stage settlement before I5. | The incident's 20 keys resolve. An invalid amendment, stale edition, omitted obligation or incorrect task binding fails at its owner. Selected and proposed revisions use the same validator. |
| I5 | I4 | [Readiness](solution-design.md#r3) and [publication](solution-design.md#publication-and-interruption) · Integrate complete checks, citations, owner eligibility, guarded decisions, prospective revalidation and interrupted publication recovery. | External findings remain visible. Stale consent changes nothing. Recovery selects the entire authorized set once and starts one reassessment. |
| I6 | I5 | [Approval](solution-design.md#approval-identity-and-replay) through [terminal inspection](solution-design.md#sign-off-execution-and-terminal-evidence) · Bind the reviewed graph and repository baseline. Load signed tasks and follow proof through independent validation and QA. | Wrong baselines and substituted revisions fail. Later drafts cannot change signed work. No-op, mixed and incomplete candidates settle only as authorized. |
| I7 | I5 for review actions, I6 for Approval display, S6 settings interface for project controls | [Workbench](solution-design.md#failure-behavior) · Replace lifecycle Git controls and local parsing with structured edits, comparisons, revision-bound observations and action-specific refusals. | Pending refresh, failed polling and out-of-order responses preserve the settled refusal and never enable a stale action. Unsaved local changes survive conflicts. |
| I8 | I2 for storage compatibility, I6 for signed restore, I7 for final packaging | [Cutover and recovery](solution-design.md#clean-cutover) · Align installer, project configuration, manifest and packaged assets. Retire conversion paths and verify consistent backup and isolated restore. | Incompatible state stays untouched. Missing evidence blocks affected work. Restoration preserves approved history without replaying an uncertain effect. |
| I9 | Integrated I1–I8 | [Validation](solution-design.md#validation-obligations) · Review the integrated candidate against the signed criteria, exclusions and adopted decisions. | Independent review confirms the required results on the exact candidate and the removal of retired runtime paths. Missing or stale proof blocks completion. |

### Assignment and file custody

The coordinator keeps the complete package, accepted baseline, current diff and checkpoint results. Use one checkout under `GW-DOC-AGENT-OPERATING-RULES`. Only the coordinator stages, commits and publishes. Assignments describe responsibilities. Reuse the same worker across related steps or execute serially when a handoff would cost more than the work.

Each worker performs the mandatory authority reads and resolves its signed references. The scoped December 9 exception does not apply. In the table, section numbers refer to `GW-DOC-CANONICAL-CONTRACTS`. Read the linked design passages, assigned requirement rows, corresponding proof rows and source dependencies in addition to the required authorities. Use the [consumer inventory](solution-design.md#canonical-owneraffected-boundaries) for entry points. Paths are relative to `src/` unless qualified from the repository root. Grouped names expand to individual files.

| Owner and coverage | Focused reading and read-only dependencies | Exclusive implementation paths |
|---|---|---|
| Coordinator · I1 and integration · R01–R24 | [Schema](solution-design.md#candidate-schema-and-identity), [layers](solution-design.md#technical-requirementsarchitecture), §§2–5, 14, 18–19. Consume the S1 persistence and S2–S4 command interfaces. | `core/{contracts,lifecycle}.ts`, `daemon/{server,runtime}.ts`. Coordinate any authorized project manifest change at repository-root `pontivus-order.toml`. |
| S1 persistence · I2 · R01–R08, R10 | [Revision ownership](solution-design.md#sqlite-revision-ownership), §§4–5, 12, 15–17, 39. Read core contracts and the daemon transaction callers. | `shell/sqlite.ts` |
| S2 authoring · I3–I4 · R01–R10, R17, R20–R22 | [Editing](solution-design.md#create-edit-and-select) through [PLAN](solution-design.md#plan), [edition selection](solution-design.md#edition-selection-and-freshness), §§10–14, 25–26, 31–32, 34–37. Read S1 writes, stage admission and provider framing. | `core/{work-item-source,governance,authority-selection,provider-contract,execution}.ts`, `shell/{work-item-source,opencode-turn,registration}.ts`, `daemon/{work-item-source,source-observation,artifact-commands,work-item-documentation,registration,authority,stage,stage-prompt,stage-feedback}.ts` |
| S3 Readiness · I4 settlement callers, I5 · R09–R12, R17 | [R3](solution-design.md#r3) through [publication](solution-design.md#publication-and-interruption), §§11–13, 17–18, 21, 25, 37. Read S1 transaction semantics, S2 material selection and S4 task validation. | I4 only `daemon/stage-settlement.ts`. I5 retains that file and adds `core/stage-admission.ts`, `daemon/proposal-publication.ts` and `daemon/stage.ts` after transfer. |
| S4 execution · I4 shared validation, I6 · R09–R17 | [PLAN](solution-design.md#plan), [Approval](solution-design.md#approval-identity-and-replay) through [terminal evidence](solution-design.md#sign-off-execution-and-terminal-evidence), §§5–10, 13, 21, 23, 37–40. Read S1 graph access, S2 decoding and the S3 callers. | S4 alone owns `daemon/approval-authority.ts`. I4 covers the shared validator and its direct inputs and callers in that file. I6 adds signing, replay, `core/candidate-verification.ts`, `daemon/{execution-actions,candidate-proof,qa-settlement}.ts` and `core/execution.ts` after transfer. |
| S5 workbench · I7 · R12–R14, R18–R22, R24 | [Observations](solution-design.md#boundaries-outside-the-six-documents), [failure behavior](solution-design.md#failure-behavior), §§18–19, 27–28, 34–35. Read browser-safe schemas, daemon responses, S6 settings and `GW-DOC-WORKBENCH-COMPONENT-ARCHITECTURE`. | Under repository-root `ui/src/`, edit `{DocumentWorkspace,ActivityWorkspace,ReadinessWorkspace,ProposalReview,MarkdownSourceEditor}.tsx` and `useWorkItemObservation.ts`. Bind action in `http.ts` and `query-keys.ts`. Retire lifecycle Git controls in `documentation-git.tsx` and `WorkItemWorkspace.tsx`. Use revision identity in `SignoffReview.tsx`. Remove document-root controls and stale query invalidation in `RepositorySettings.tsx` and `settings-queries.ts`. |
| S6 installation · I8 · R23–R24 | [Cutover and restore](solution-design.md#clean-cutover), §§14–16, 22, 32, 35, 39. Read S1 schema, S4 replay checks and `GW-DOC-INSTALLATION-READINESS`. | Remove document-root migration in `daemon/settings.ts` and replace root eligibility checks in `daemon/settings-readiness.ts`. Retain unrelated project safeguards. Own the production paths in [I8 replacements](#required-deletionsreplacements), including `installer/legacy-codecs.ts` and `shell/installer-database.ts` for converter removal only. |

### Execution waves

1. **Foundation.** The coordinator completes I1 and pins the shared types, commands and observation shapes. S1 implements I2. S6 may read the build and installer entry points against that snapshot. Defer all converter removal until its consumers are ready.
2. **Authoring.** After the I3 entry check, S2 completes I3 and supplies the I4 decoder and selected or prospective R2, DESIGN and PLAN material. S4 adapts `validateTaskDefinitions` to those verified revisions. S3 connects all four settlement calls for proposal review, PLAN conformance, R3 repair preview and delivery admission. Keep REVIEW and DELIVERY distinct. The coordinator verifies the joined I4 result before I5. In parallel S5 may implement field editing against stable I1 types. S6 may implement compatibility and settings changes against stable I2 reads and release the settings interface to S5.
3. **Review and execution.** After the I5 entry check S2 releases `daemon/stage.ts` to S3. S3 completes I5 using the stable I4 validator. After the I6 entry check S2 releases `core/execution.ts` to S4. S4 implements I6 while S5 binds settled I5 actions and S6 prepares packaging changes. S5 binds Approval display and S6 binds restore only after S4 releases the verified interfaces.
4. **Integration.** The coordinator joins I7 and I8 after all authorized consumer replacements, checks the complete diff and schedules shared checks centrally under the verification contract. Reuse a result only for the same inputs and purpose where permitted. Freeze writes before I9. A reviewer who contributed no candidate changes independently reads the signed package, exact diff and evidence. The reviewer reports findings without editing. Route fixes to the owning writer and repeat affected checks and independent review on the changed candidate.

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

## Expected production and test/validation surface

I1–I7 use the design's consumer inventory. I8 owns installation, configuration, packaging and restore. I9 verifies the integrated result. The following test dispositions describe the future change surface under `GW-DOC-AGENT-OPERATING-RULES`. They confer no test-edit permission. If separately authorized, S5 owns both UI cases in their shared file and releases the fixture dependency before S6 retires it. S6 owns the conversion and instruction cases. The coordinator verifies these handoffs before removing production dependencies.

| Current test and manifest gate | Required disposition before removing its dependency |
|---|---|
| `tests/convert-work-items.test.ts` · R3-CONVERSION · `r3-conversion` | Retire the converter-specific test and gate with the obsolete tool. Replace the imported review fixture in the UI consumer first. Preserve predecessor evidence outside the runtime. |
| `tests/readiness-instruction-adoption.test.ts` · R3-INSTRUCTION-ADOPTION · `r3-instruction-adoption` | Remove the legacy installation dependency. Verify current instruction installation and preservation of valid custom settings. Refuse stale configuration writes without modification. |
| `tests/workflow-r3-repair-review.test.ts` · R3-RP-READINESS-UI · `r3-rp-readiness-ui` | Replace converted review setup and Markdown assertions with a native review. Prove exactly one consent, receipt and reassessment and the selected R3 revision after Advance. |
| Same file · R3-RP-APPROVAL-UI · `r3-rp-approval-ui` | Replace lifecycle Git staging and file mutation with revision selection. Prove pending effects withhold sign-off and changing the reviewed revision invalidates eligibility. |

## Required deletions/replacements

I2–I3 retire path-backed lifecycle storage and reconciliation. I4–I5 retire decision parsing from Markdown and lifecycle file publication. I6–I7 remove lifecycle Git reconstruction, staging and duplicate browser admission. Preserve permanent project authority processing, unrelated installation safeguards and historical evidence.

I8 removes `scripts/convert-work-items.ts` and the predecessor conversion entry in `src/installer/legacy-conversion.ts` after moving current-only configuration handling to its installation owner. Remove the converter invocation and offline path from `src/installer.ts`, both tool entries from `src/installer/layout.ts` and both build inputs from `scripts/build-application.ts`. Replace the required converter checks in `scripts/package-release.ts` and `scripts/verify-release.ts` with rejection of either converter entry and preservation of application and installer integrity checks. Remove obsolete codec and installer database paths used solely for conversion. Keep the current installer tools entry and full TypeScript test inclusion.

## Completion evidence

Attach the actual changed surface, verification results, independent review and unresolved issues to the existing evidence streams. Demonstrate the [bidirectional trace](solution-design.md#follow-one-obligation-in-both-directions) from an approved criterion to terminal evidence and back. Include interrupted recovery and both terminal research routes.

## Minimum-change forecast

Expect a new SQLite schema, revised artifact and transport contracts, and removal of lifecycle path configuration. Reuse existing runtime dependencies, writer, decision streams and verification owners. No new service, migration utility, dual storage, provider access to SQLite or alternative task model.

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
