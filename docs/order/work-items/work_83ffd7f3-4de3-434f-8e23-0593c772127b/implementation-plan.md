<!-- Order template: change-plan-v2; authority: GW-DOC-LIFECYCLE-CONTEXT-V2, GW-DOC-CANONICAL-CONTRACTS-V2, GW-DOC-SPECIFICATION-STANDARD-V2, GW-DOC-LIFECYCLE-CONTEXT, GW-DOC-CANONICAL-CONTRACTS, GW-DOC-SPECIFICATION-STANDARD, GW-DOC-TECHNICAL-ARCHITECTURE, GW-DOC-TECHNICAL-DECISIONS, GW-DOC-VALIDATION-STANDARD, GW-DOC-AGENT-OPERATING-RULES, GW-DOC-MINIMUM-CHANGE, GW-DOC-SYSTEMS-GOVERNANCE-PYRAMID-V1, GW-DOC-SYSTEM-BRIEF, GW-DOC-PRODUCT-IDENTITY, GW-DOC-WORK-ITEM-DOCUMENT-SYSTEM, GW-DOC-MARKDOWN-WORKBENCH, GW-DOC-WORK-LIFECYCLE, GW-DOC-WORKBENCH-UX, GW-DOC-INSTALLATION-READINESS, GW-DOC-WORKBENCH-COMPONENT-ARCHITECTURE, GW-DOC-OPENCODE-INTEGRATION-V1, GW-DOC-EXECUTION-CONTROL-PLANE -->
# SQLite lifecycle revisions from intake to verified completion

**Unsigned planning draft for Order 0.6.0** · [Work request](work-request.md) · [Solution design](solution-design.md)

## Exact task units/dependencies/objectives

The [adoption decisions](solution-design.md#decisions-required-before-implementation) precede implementation. Complete these tasks with their respective owners.

| Task | Depends on | Action and evidence required to close |
|---|---|---|
| A1 | Work request | Resolve the P2 product boundary and predecessor access decision. Record the accepted recovery guarantee and disposition of existing installations at the product owner. |
| A2 | A1 | Resolve the three P3 rows together. Produce accepted Requirements covering the four WorkItem kinds, editor, queue, workflow and installation. Identify each changed owner and the observable behavior retained or replaced. |
| A3 | A2 | Align P4 with accepted Requirements, record the [P5 decision changes](solution-design.md#p5-decision-scope) at `GW-DOC-TECHNICAL-DECISIONS`, then reconcile P6. In `GW-DOC-CANONICAL-CONTRACTS` §§5–6 address reviewed project refs with null or earlier commits, exact baseline proof and independent Order provenance. Verify all affected editions, supersession links and manifest bindings together before adoption. |
| A4 | A3 | Reconcile the design and delivery plan with the adopted owners. Obtain independent P1–P7 review tracing each accepted requirement through the applicable architecture, decisions and contracts to its disposition and proof. Trace every proposed effect back to its authority. Resolve conflicts and missing bindings before Readiness and explicit sign-off. |

The proposed implementation is one cumulative change. Its steps share contracts, the SQLite schema and the same publication path. Ordered independent candidates could not consume earlier candidates' edits.

| planTaskId | independent on Approval.baselineCommit | task-local refs/concern scope | ordering-only dependsOn + rationale | physical forecast + semantic owner/effect boundary | independent gateIds/validation + safe overlap |
|---|---|---|---|---|---|
| Proposed SQLite lifecycle replacement | Requires adopted baseline after A4 | Accepted R2 bindings pending across core, foundation, shell, daemon and UI | None external to this unit | Steps I1–I9 below, integrated in one candidate | No concurrent candidate. Resolve exact gates before delegation. |

## Requirement/design traceability

These steps trace the request to the design pending accepted R2 IDs. Each row identifies the owner of the change and the observation required for completion. Dependencies express implementation order within the proposed unit.

| Step | After | Design and implementation objective | Completion observation |
|---|---|---|---|
| I1 | A4 and sign-off | [Schema](solution-design.md#candidate-schema-and-identity) · Define the six closed variants, identity rules and canonical encoding in core. Derive provider and editor choices from them. | All four kinds select the correct route. Invalid versions, duplicate members and foreign references fail. Narrative formatting cannot affect control decisions. |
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

Use the [consumer inventory](solution-design.md#canonical-owneraffected-boundaries) for the production forecast. I1–I2 affect contracts and persistence. I3–I6 affect stage, authority, provider, publication, approval and execution consumers. I7 covers the workbench and its observation boundary. I8 includes `src/installer.ts`, project setup, packaging and restore. I9 uses the integrated candidate. No test edits are authorized by this draft.

## Required deletions/replacements

Remove obsolete behavior in the step that replaces it. I2–I3 retire path-backed lifecycle storage and reconciliation. I4–I5 retire decision parsing from Markdown and lifecycle file publication. I6–I7 remove lifecycle Git reconstruction, staging and duplicate browser admission. I8 removes predecessor document conversion and its distribution entries. Preserve permanent project authority processing, unrelated installation safeguards and historical evidence.

## Completion evidence

Attach the actual changed surface, verification results, independent review and unresolved issues to the existing evidence streams. Demonstrate the [bidirectional trace](solution-design.md#follow-one-obligation-in-both-directions) from an approved criterion to terminal evidence and back. Include interrupted recovery and both terminal research routes.

## Minimum-change forecast

Expect a new SQLite schema, revised artifact and transport contracts, and removal of lifecycle path configuration. Reuse existing runtime dependencies, writer, decision streams and verification owners. No new service, migration utility, dual storage, provider access to SQLite or alternative task model.

## Verification contract

Apply `GW-DOC-VALIDATION-STANDARD`, `GW-DOC-MINIMUM-CHANGE` and `GW-DOC-AGENT-OPERATING-RULES`. For delivery, give the cumulative task an ID, scope, exclusions and authority references. Bind each delegated R2 obligation to that task's acceptance references. Resolve each criterion proof to its authorized gate or operation IDs at the selected baseline under `GW-DOC-CANONICAL-CONTRACTS` §§37.4, 38.1 and 40. Identify which existing checks supply checkpoint evidence. I9 requires strict compilation, schema checks, authorized behavioral evidence, independent semantic review and a scope audit of the integrated candidate. Earlier feedback alone cannot close a signed criterion.

## Canonical order-tasks block

The current request covers design and planning only. Under `GW-DOC-CANONICAL-CONTRACTS` §37.4 this draft delegates no execution. A delivery revision requires accepted scope and concrete proof bindings before sign-off.

```order-tasks
{"version":1,"tasks":[]}
```
