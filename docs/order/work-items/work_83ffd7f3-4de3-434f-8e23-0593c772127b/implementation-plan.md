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

The proposed implementation is one cumulative change. Its steps share contracts, the SQLite schema and the same publication path. Ordered independent candidates could not consume earlier candidates' edits.

| planTaskId | independent on Approval.baselineCommit | task-local refs/concern scope | ordering-only dependsOn + rationale | physical forecast + semantic owner/effect boundary | independent gateIds/validation + safe overlap |
|---|---|---|---|---|---|
| SQLITE-LIFECYCLE | Yes, on the adopted and signed baseline | R01–R24 across core, foundation, shell, daemon and UI | None. All changes share the storage contract. | I1–I9 in one candidate, limited to the [consumer inventory](solution-design.md#canonical-owneraffected-boundaries) and I8 allocations below | [Verification contract](#verification-contract). No concurrent candidate. |

## Requirement/design traceability

The [verification contract](#verification-contract) maps the R2 IDs to these ordered steps. The task excludes imports, compatibility readers, new correction permissions, changes to unrelated account behavior and delivery automation.

| Step | After | Design and implementation objective | Completion observation |
|---|---|---|---|
| I1 | A4 and sign-off | [Schema](solution-design.md#candidate-schema-and-identity) · Implement the six specified variants, identity rules and canonical encoding in core. Derive provider and editor choices from them. | All four kinds select the correct route. Invalid versions, duplicate members and foreign references fail. Narrative formatting cannot affect control decisions. |
| I2 | I1 | [Storage](solution-design.md#sqlite-revision-ownership) · Implement immutable content, frozen dependencies, selected heads and transactional writes in the SQLite shell under daemon custody. | Competing saves admit one winner. Restart preserves selections. Attempts to change retained bytes or edges fail. |
| I3 | I2 | [Intake and editing](solution-design.md#create-edit-and-select) · Replace discovery, title, archive, source observation, save and proposal handling. Bind authenticated reads, provider turns and feedback to the admitted revisions. | A clone creates no queue. Reopen, return, cancellation and stale drafts preserve identity. Investigation and Audit terminate without delivery outputs. |
| I4 | I3 | [R2](solution-design.md#r2) through [PLAN](solution-design.md#plan) · Connect authority selection, registration, DESIGN coverage and signed task decoding to the same stage inputs. | The incident's 20 keys resolve. An invalid amendment, stale edition, omitted obligation or incorrect task binding fails at its owner. |
| I5 | I4 | [Readiness](solution-design.md#r3) and [publication](solution-design.md#publication-and-interruption) · Integrate complete checks, citations, owner eligibility, guarded decisions, prospective revalidation and interrupted publication recovery. | External findings remain visible. Stale consent changes nothing. Recovery selects the entire authorized set once and starts one reassessment. |
| I6 | I5 | [Approval](solution-design.md#approval-identity-and-replay) through [terminal inspection](solution-design.md#sign-off-execution-and-terminal-evidence) · Bind the reviewed graph and repository baseline. Load signed tasks and follow proof through independent validation and QA. | Wrong baselines and substituted revisions fail. Later drafts cannot change signed work. No-op, mixed and incomplete candidates settle only as authorized. |
| I7 | I6 | [Workbench](solution-design.md#failure-behavior) · Replace lifecycle Git controls and local parsing with structured edits, comparisons, revision-bound observations and action-specific refusals. | Refresh, failed polling and out-of-order responses never flash away a settled refusal or enable a stale action. Unsaved local changes survive conflicts. |
| I8 | I7 | [Cutover and recovery](solution-design.md#clean-cutover) · Align installer, project configuration, manifest and packaged assets. Retire conversion paths and verify consistent backup and isolated restore. | Incompatible state stays untouched. Missing evidence blocks affected work. Restoration preserves approved history without replaying an uncertain effect. |
| I9 | I8 | [Validation](solution-design.md#validation-obligations) · Review the integrated candidate against the signed criteria, exclusions and adopted decisions. | Independent review confirms the required results on the exact candidate and the removal of retired runtime paths. Missing or stale proof blocks completion. |

## Module ownership/decomposition constraints and architecture-feedback checkpoints

Use the [layer responsibilities](solution-design.md#technical-requirementsarchitecture). Review the actual diff and compiler-resolved dependencies against the adopted decisions at each checkpoint. Record evidence before starting the dependent step. Stop on missing proof or a boundary violation. Return changes in semantic ownership or missing contracts to Design.

| Before | Required evidence from the preceding steps |
|---|---|
| I3 | I1–I2 show one schema owner, immutable content and edges, and atomic writes. Demonstrate rejection of a late dependency and a competing save without partial changes. |
| I6 | I3–I5 trace authority selection through admission and consent. Show a formatting-independent R2 result, a refused stale repair and recovery of exactly one authorized reassessment. |
| I9 | I6–I8 reconstruct the approved task from pinned revisions and baseline evidence. Show stale browser observations cannot enable writes and an incompatible installation remains untouched during recovery. |

## Expected production and test/validation surface

I1–I7 use the design's consumer inventory. I8 owns installation, configuration, packaging and restore. I9 verifies the integrated result. The following test dispositions describe the future change surface under `GW-DOC-AGENT-OPERATING-RULES`. They confer no test-edit permission.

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
| R10–R12 | I3–I5 | `r3-response-encoding`, `r3-document-review`, `r3-rp-consent`, `r3-rp-settlement`, `r3-rp-recovery`, `r3-rp-readiness-ui` | Reject missing subjects and stale consent. Retain nonrepairable findings. Prove complete prospective revalidation, interrupted settlement and one reassessment. |
| R13–R14 | I6 | `approval-package-membership`, `approval-prereq-baseline`, `approval-signed-history`, `r3-rp-approval-ui` | Match pinned bytes for null and prior commit provenance. Reject changed bytes, remapping and equal-digest revision substitution. Replay against the approved graph after later edits. |
| R15–R17 | I3, I6 | `sqlite-terminal-evidence` (proposed) | Prove early terminal routes, signed task reconstruction, criterion-specific independent review, bounded recovery, no-op settlement and complete QA membership. |
| R18–R22 | I3, I7 | `sqlite-workbench` (proposed) | Preserve dirty fields and literal narrative. Observe refusal through first failure, pending refresh and superseded responses. Reject stale dispatch and distinguish REVIEW from REPAIR. |
| R23–R24 | I8 | `sqlite-cutover` (proposed), `r3-instruction-adoption` | Prove fresh setup, rejection of incompatible state without writes, consistent restore, incomplete evidence refusal and absence of converter entries from release media. |

At I9 require `typecheck` and `build` plus all behavioral results above, independent semantic review and the actual scope audit. Apply `GW-DOC-VALIDATION-STANDARD` and `GW-DOC-MINIMUM-CHANGE`. Require selected manifest commands, material bindings and authorized literal oracles for the stated outcomes before signing. A matching gate name or a prior Markdown-based result supplies no evidence for a changed criterion.

## Canonical order-tasks block

The current request covers design and planning only. Under `GW-DOC-CANONICAL-CONTRACTS` §37.4 this draft delegates no execution. A delivery revision requires accepted scope and concrete proof bindings before sign-off.

```order-tasks
{"version":1,"tasks":[]}
```
