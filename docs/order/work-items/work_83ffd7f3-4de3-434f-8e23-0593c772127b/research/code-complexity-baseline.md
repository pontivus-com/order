# AS IS code and complexity baseline

[R1 evidence](../research.md#affected-producerconsumer-path) · [Sequence](../solution-design.md#solution-design-meta-plan)

## Measured scope

**Source pin:** `3241995695e16926f8483b6844e3aff4caef7b86` on `release/v0.6.0` (31 December 2026). Comparison with `1d724a5ed6199400efe68571c9d4ccc0b0fdd9d9` shows only WorkItem documentation changes. The temporary measurement commit `eca869a5df854c99e8e5ba25ed73019dd3cd2741` changes only the measurement workflow; the measured source bytes are unchanged. Original totals at `d75a1f5b4c02660182731883edb3024f1bcab05a` reconcile exactly.

| Tracked `.ts`/`.tsx` scope | Files | Physical lines | Earlier lexical control proxy | AST decision points | AST function bodies | Maximum per-function AST nesting |
|---|---:|---:|---:|---:|---:|---:|
| Backend and installer, `src/` | 80 | 55,669 | 5,533 | 11,869 | 3,885 | 20 |
| Workbench, `ui/src/` | 81 | 25,891 | 1,097 | 5,367 | 1,769 | 20 |
| Build and distribution, `scripts/` | 7 | 1,943 | 213 | 604 | 128 | 15 |
| **Production and tooling, counted once** | **168** | **83,503** | **6,843** | **17,840** | **5,782** | **20** |
| Tests and fixtures, `tests/`, separately | 59 | 5,689 | 582 | 971 | 845 | 6 |
| **Affected primary-module inventory below** | **65** | **56,215** | **4,993** | **12,692** | **3,797** | **20** |
| Other production and tooling modules | 103 | 27,288 | 1,850 | 5,148 | 1,985 | **not individually consolidated** |

**Physical lines:** select tracked blobs using `git ls-tree -r --name-only <commit>`, filter `.ts`/`.tsx` under the four roots, then count decoded physical lines with Python `splitlines()` (blank lines and comments included). The full 227-file count was reconciled with the previous tracked inventory, including the 33-line `ui/src/OpenCodeAccountControl.tsx`. Generated/vendor files, Markdown, resources, JSON schemas, styles, other configuration and packaging output are excluded from these TypeScript totals; they are considered as dependencies, not zero-cost code. Every affected module belongs to exactly one primary group below; shared code is not added again for the second consumer.

**Measurement methods:** physical lines are Git-blob `splitlines()` counts. The retained lexical control proxy masks comments/strings and counts `if`, `switch`/`case`, loops and `catch` with brace-associated nesting; it excludes ternaries and short-circuit decisions. The separately measured **TypeScript AST** counts `if`, `switch`, case/default clauses, loops, `catch`, conditional expressions and `&&`/`||`/`??` binary nodes. Each syntax node contributes once to its module total. A function body is a declaration, expression, method or arrow body; its maximum decision nesting stops at inner function boundaries. A concise arrow returning another function can overlap body counts, so per-function sums are not used as the nonduplicated module total. Both measures are diagnostic, not cyclomatic complexity or behavioral correctness. Compare a measure only with the same algorithm on both revisions.

These are diagnostic denominators, not code-reduction targets. In particular, the full-scope total includes unaffected responsibilities. R2 and DESIGN, not a line count, determine what may legitimately disappear.

## Compiler-resolved consumers

The exact source at the pinned revision was checked by `node_modules/.bin/tsc --noEmit --explainFiles` with **TypeScript 7.0.2**, using Node **26.13.0**, Bun **1.4.4** and `bun ci`. The 14,272-line explanation run succeeded. TypeScript 7's native compiler does not export the old JavaScript compiler AST API, so a **temporary, separately installed TypeScript 6.0.3** compiler API resolved source import specifiers and measured syntax trees; it did not change the project's dependency lock or production source. The exact temporary inline procedure remains available through `git show eca869a5df854c99e8e5ba25ed73019dd3cd2741:.github/workflows/r1-source-investigation.yml`; the successful measurement is GitHub Actions [run 52879246643](https://github.com/pontivus-com/order/actions/runs/52879246643). The workflow is temporary execution scaffolding and must not survive the R1 documentation candidate.

**Compiler-resolution method:** parse `tsconfig.json`, create the TypeScript 6 Program, visit the 227 tracked project `.ts`/`.tsx` sources, resolve literal import, export and dynamic-import specifiers through `ts.resolveModuleName` and build direct and reverse graphs. Count distinct importer and target modules, not duplicated symbol imports; walk the reverse graph for transitive exposure. An import edge is **type-only** only when its full declaration/import-specifier list is explicitly type-only; other edges are runtime-capable, not proof of actual execution. This analysis obtained **1,631 distinct local TypeScript edges**, **89 syntactically type-only edges** and no detected core→effect, shell→daemon or browser→effect imports. Five excluded relative references are one `package.json`, three resource JSON imports and one stylesheet, **not unresolved TypeScript modules**. Native TypeScript 7 compilation corroborates the source validity but is not represented as a TypeScript 7 AST analysis.

| Resolved target module | Direct production/tooling importers | Direct test importers | Type-only importers (all roots) | Direct outgoing modules | Transitive incoming exposure |
|---|---:|---:|---:|---:|---:|
| `src/core/contracts.ts` | 116 | 42 | 50 | 0 | 182 |
| `src/core/canonical.ts` | 46 | 4 | 0 | 2 | 170 |
| `src/core/work-item-source.ts` | 26 | 23 | 0 | 2 | 156 |
| `src/core/authority-selection.ts` | 5 | 0 | 0 | 3 | 88 |
| `src/core/execution.ts` | 21 | 2 | 0 | 2 | 122 |
| `src/core/stage-admission.ts` | 31 | 12 | 1 | 7 | 119 |
| `src/core/workflow-observation.ts` | 12 | 0 | 6 | 6 | 78 |
| `src/shell/authority-bytes.ts` | 6 | 0 | 0 | 5 | 79 |
| `src/shell/sqlite.ts` | 38 | 42 | 0 | 6 | 92 |
| `src/daemon/approval-authority.ts` | 12 | 3 | 0 | 23 | 61 |
| `ui/src/useWorkItemObservation.ts` | 8 | 0 | 2 | 7 | 11 |

The complete 227-module source-resolution/AST result is retained in the successful job log, including per-module direct in/out, type-only importers, transitive exposure, AST branches, function count and decision nesting, plus 75 largest function bodies by branch count with file/line spans. The historical TypeScript 7 compiler-resolved direct importer counts agree with the corresponding rows above. Source importability and import counts do not prove semantic authorization, a particular field's consumption, runtime reachability or absence of resource/data coupling.

Previous fixture reverse-reach counts remain 22 for `tests/external-opencode-api.ts`, 20 for `tests/workflow-browser-journey.test.ts`, 13 for `tests/stage-readiness-repair.test.ts` and eight for `tests/convert-work-items.test.ts`; their sets overlap. The directly importing test `tests/workflow-r3-repair-review.test.ts` still creates an independent dependency on conversion tooling. The previous compiler trace found no local import cycle; the repeated, source-wide resolution here found no effect-direction violation. Neither establishes the correctness of runtime workflow decisions.

## Architectural responsibilities and supporting measurements

### Exclusive primary-module baseline

The 65 principal affected modules are partitioned by primary measurement custody, not an assertion that a shared canonical carrier has just one reader. Each module's physical lines, AST decision points and function bodies count once. A group's maximum is the maximum **within one function body**; its direct in/out values are the earlier *source-static, deduplicated external group edges*, retained only as an exposure comparison (not rebranded as compiler output). The compiler-resolved module-level graph above and its complete run log govern dependency claims.

| Responsibility and current primary modules | Files | Physical lines | AST function bodies | AST decision points | Max function nesting | Previous group in / out |
|---|---:|---:|---:|---:|---:|---:|
| Types, identity and SQLite (`core/contracts`, `core/canonical`, `shell/sqlite`) | 3 | 4,676 | 261 | 513 | 9 | 162 / 5 |
| Intake, source edits and custody (source core/shell/daemon, Create/Queue/WorkItem UI) | 9 | 6,931 | 440 | 1,488 | 20 | 54 / 40 |
| Authority and R1 context (authority selection/catalog, authority daemon, stage prompt) | 4 | 2,825 | 212 | 542 | 9 | 36 / 21 |
| R2 and registration (`core/governance`, `daemon/registration`) | 2 | 993 | 93 | 246 | 9 | 23 / 10 |
| PLAN tasks and coverage (`core/execution`, Document Workspace) | 2 | 2,166 | 132 | 553 | 10 | 25 / 18 |
| R3 review and publication (stage admission/settlement/publication, Readiness/Proposal UI) | 5 | 6,808 | 476 | 2,111 | 19 | 48 / 46 |
| Feedback, repair and observation (workflow observation, feedback/save/coordinator, hook/Activity UI) | 6 | 3,690 | 288 | 962 | 9 | 51 / 51 |
| Stage orchestration and HTTP (`daemon/stage`, runtime, server) | 3 | 4,321 | 275 | 1,066 | 10 | 71 / 47 |
| Provider contract and transport (`core/provider-contract`, `shell/opencode-turn`, opencode shell) | 3 | 3,397 | 240 | 679 | 9 | 24 / 7 |
| Sign-off/Approval (approval daemon, Acceptance UI, authority-byte shell) | 3 | 3,051 | 224 | 634 | 11 | 20 / 34 |
| Execution, candidate and QA (execution turn, candidate proof, settlement, validation, terminal UI) | 9 | 6,221 | 446 | 1,329 | 17 | 24 / 42 |
| Historical conversion, installer and packaging (installer/converter/database, release scripts) | 8 | 6,444 | 410 | 1,534 | 15 | 3 / 26 |
| Git, project and setup recovery (documentation Git, project/config/setup, readiness, lifecycle) | 6 | 3,064 | 220 | 648 | 7 | 40 / 17 |
| Editor and Workbench context (Markdown editor, WorkItem context) | 2 | 1,628 | 80 | 387 | 10 | 1 / 17 |
| **Affected union, each named module once** | **65** | **56,215** | **3,797** | **12,692** | **20** | *not additive* |

The same census covers the other 103 production/tooling modules (27,288 physical lines, 1,985 functions and 5,148 AST decision points). Examples of individual bodies requiring semantic cohesion review—not automatic deletion on size grounds—are `ui/src/WorkItemWorkspace.tsx:160–2986` (652 points, 20 nesting levels), `src/daemon/server.ts:743–1426` (278, 7), and `src/core/stage-admission.ts:2246–2556` (146, 19). The exact function/line evidence is in the measurement run.

### Decision, representation and effect ownership

Use the 20 producer→consumer traces in [R1](../research.md#affected-producerconsumer-path) for the complete source locations, applicable P1–P6 and historical P7 provenance. The following pairs the measured primary responsibilities with named source functions and the particular current boundary; it does not redefine their governing contracts.

| Boundary and actual functions/consumers | AS IS state, writers, recovery or classification |
|---|---|
| Intake and R1 — `requestedOutcome`, `validateRequiredIntakeSections`, `workItemDocumentPath`; `daemon/source-observation`, `daemon/work-item-source`, queue/editor | Working-tree Markdown and metadata are mutable input; digest/identity and SQLite decisions are separate. Source reconciliation and guarded Save/rename/archive recover file effects. Portable discovery is **currently required**; heading-derived outcome and fence/literal-scan mismatch are interpretation risks, not proof of a changed lifecycle decision. |
| R2 authority — `projectRequirementOwners`, `declaredRequirementKeys`, `validateAuthoringMaterial`, `checkRegistration`, `daemon/registration` | One canonical parser supplies REFERENCE/DELTA owner facts, while manifest registration is a separately authorized writer. Layout restrictions partly exceed the documented grammar; recommendation checks and Advance settlement are unequal. A proposed changed parser or new owner cannot be inferred from these counts. |
| DESIGN and PLAN — `parseSignedPlan`, `parseSignedTaskBlockFromPlan`, `requirementCoverageGaps`, `ui/DocumentWorkspace`, `daemon/stage-settlement` | The single strict fenced task parser has multiple legitimate callers; PLAN task definitions are immutable upon signing, unlike later mutable task progress. DESIGN/PLAN use separately bound context and are revalidated when selected inputs change. Repeated use of the parser is **not duplicated decision ownership**. |
| Readiness and correction — `scopeEvidenceGaps`, `citedReplacementRequired`, `findingsSection`, `clearFindingsText`, `daemon/proposal-publication` | Typed findings, citations, proposals and receipts govern correction and consent. Comparing CLEAR to an exact English sentence makes admission depend on display copy; uniquely titled section matching has an explicit contract limit. Pending repairs do not authorize Advance. |
| Observation and replay — `useProposalEligibility`, `renderStageFeedbackEvidence`, `readCapturedStageFeedback`; Activity Workspace | SQLite Run/Event sequences are durable. Captured provider requests are proof input; replay requires English section headers. React Query status and transient errors are **not** durable refusal ownership. The reported flash is statically plausible, not independently reproduced. |
| Stage coordination/provider — `daemon/stage`, `daemon/runtime`, `daemon/server`, `core/provider-contract`, `shell/opencode-turn` | Core validates deterministic decisions and provider framing; shell owns process/network effects and daemon owns guarded publication, human commands and replay. Request-response capture is evidence, not an alternate canonical decision store. |
| Sign-off and historical reconstruction — `daemon/approval-authority`, `shell/authority-bytes`, `shell/sqlite` | Artifact identity, selected revision/commit/digest and sequenced human consent are distinct. Immutable signed task definitions are read from the approved PLAN; mutable progress is joined by Approval/task ID. Historical read-only projection must not become a new acceptance. |
| Builder, independent review and QA — two `protectedPaths` constructions in `daemon/execution-turn` plus `core/candidate-verification`, `daemon/candidate-proof`, `daemon/qa-settlement` | Repository candidate effects and immutable approvals have different writers and recovery. Both execution turns independently filter `orderSource` and map paths: **demonstrated duplicate decision projection**. Candidate evidence, no-op/mixed outcomes and independent QA have distinct proof and terminal owners. |
| Git and installation — `shell/documentation-git`, `shell/project`, `shell/installer-database`, `installer/legacy-conversion`, conversion/release scripts | Lifecycle file operations coexist with independent Git identity, project input, guarded patch, setup/rollback, distribution and conversion callers. The predecessor converter is **active** for installation/build/tests; removal requires explicit authority and proof, not a raw LOC inference. |
| Workbench and terminal — `MarkdownSourceEditor`, WorkItem/Readiness/Acceptance workspaces, `TerminalResult`, `core/lifecycle` | Browser owns presentation/dirty state and consumes typed facts; daemon owns transitions. CodeMirror is current code while P4 §29 and P5 editor guidance conflict. Early Investigation/Audit terminals, Approval and QA remain distinct and are not replaceable by rendering historic Markdown. |

### Coverage, authority and evidence limitations

- **Coverage:** every one of the 20 original consumer paths is classified in [R1](../research.md#affected-producerconsumer-path). The 65-module subset represents the principal directly affected production paths; the other 103 production/tooling files and all 59 test files were still counted in the denominator. Shared proof/fixture and packaging effects are traced without counting them as duplicated semantics.
- **Required and legitimate foundations:** canonical types, schema validators, one signed-PLAN decoder, exact Git and authority bytes, sequenced human decisions, immutable approval identity, candidate isolation, independent proof and unrelated setup Git machinery have independent purposes. Removing their readers solely to reach a code-size target is not justified (`GW-P1-DOD`, `GW-P1-FCIS`, `GW-P1-SOC`, `GW-P1-DRY`, `GW-P1-STRICT-TYPING`, `GW-DOC-MINIMUM-CHANGE-V1`).
- **Architectural classification:** layout and English-label use for workflow decisions contradict the presentation-independent P1 rule; the execution-origin filter is independently implemented twice. R2 recommendation/admission is an evidenced behavioral asymmetry, **not automatically** an unauthorized Advance. The Workbench error has a statically exposed persistence gap, not an independently reproduced browser outcome. WorkItem intake and ordinary P3 declaration recognition coexist in `src/core/work-item-source.ts` despite distinct current P4 responsibilities; this is a SoC ownership concern for the subsequent design review, not proof that a new abstraction is required. P3/P6 declaration ambiguity and conflicting P4/P5 editor guidance require authority-owner disposition. No data-model replacement is assumed.
- **Measurement scope:** TypeScript 7 successfully compiled and explained the complete source, and the TypeScript 6 compiler API resolved the project-local source graph and calculated AST complexity for all 227 tracked TypeScript modules. This closes the requested quantitative census without making its totals architecture rules. AST declaration-level type-only classification cannot prove every symbol's actual runtime use; non-TypeScript resource/config dependencies and semantic consumer authority require the separately traced source/effect evidence. Compiler parsing does not reproduce runtime incident timing or recovery.
- **Runtime limits:** no operator event-store replay, browser timing reproduction, interruption test or installation recovery simulation was executed. The original incident evidence is retained as an observation, not relabeled as reproduced. No test or production files were changed, and no broad test campaign was run.
- **R1 decision boundary:** machine-readable SQLite revisions, portability, old-format retirement, authority declaration semantics and editor behavior need explicit R2/P3–P6 adoption before DESIGN can select the TO BE structure. No proposed deletion or duplication estimate here is a commitment.

**R1 Step 2 status:** the quantitative census and source-verified responsibility/effect trace now cover the original 20 consumer paths and all material preservation classes. Findings remain advisory evidence for human R1 review. Runtime browser timing and recovery were not reproduced; authority changes are reserved to their owners. R2 preservation and DESIGN may begin only after the applicable human stage decision, never because the AST or import counts are large.

