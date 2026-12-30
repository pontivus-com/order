# AS IS code and complexity baseline

[R1 evidence](../research.md#affected-producerconsumer-path) · [Sequence](../solution-design.md#solution-design-meta-plan)

## Measured scope

**Pinned source:** `9a52d1d5a1a9b507d755075c398c32bccfb0047e` on `release/v0.6.0` (30 December 2026). The Git comparison from `1d724a5ed6199400efe68571c9d4ccc0b0fdd9d9` changes only this WorkItem documentation; the TypeScript source tree is unchanged. Git tree/blob measurements below were repeated at the pinned HEAD. The former `d75a1f5b4c02660182731883edb3024f1bcab05a` totals reconcile exactly.

| Tracked `.ts`/`.tsx` scope | Files | Physical lines | Control-statement proxy | Maximum control-brace nesting proxy |
|---|---:|---:|---:|---:|
| Backend and installer, `src/` | 80 | 55,669 | 5,533 | 8 |
| Workbench, `ui/src/` | 81 | 25,891 | 1,097 | 4 |
| Build and distribution, `scripts/` | 7 | 1,943 | 213 | 4 |
| **Production and tooling, counted once** | **168** | **83,503** | **6,843** | **8** |
| Tests and fixtures, `tests/`, separately | 59 | 5,689 | 582 | 3 |
| **Affected primary-module inventory below** | **65** | **56,215** | **4,993** | **5** |
| Other production and tooling modules | 103 | 27,288 | 1,850 | 8 |

**Physical lines:** select tracked blobs using `git ls-tree -r --name-only <commit>`, filter `.ts`/`.tsx` under the four roots, then count decoded physical lines with Python `splitlines()` (blank lines and comments included). The full 227-file count was reconciled with the previous tracked inventory, including the 33-line `ui/src/OpenCodeAccountControl.tsx`. Generated/vendor files, Markdown, resources, JSON schemas, styles, other configuration and packaging output are excluded from these TypeScript totals; they are considered as dependencies, not zero-cost code. Every affected module belongs to exactly one primary group below; shared code is not added again for the second consumer.

**Complexity signal definition (measurement specification v1):** lexically mask comments and single-, double- and backtick-delimited string content while retaining newlines. Count syntactic occurrences of `if(`, `switch(`, `case … :`, `for(`, `while(` and `catch(` or `catch {`; the sum is the *control-statement proxy*. Follow the braces associated with these control introductions and record the maximum nested count as the *control-brace nesting proxy*. This is a reproducible lexical diagnostic, **not** a TypeScript-AST branch count or cyclomatic complexity. It omits ternaries, short-circuit expressions, unbraced controls, template interpolations and semantics of JSX/TypeScript types. Source-blob identities and the measurement definition must stay fixed for comparisons; a future AST result must be labeled and measured on both sides rather than silently compared as the same metric.

These are diagnostic denominators, not code-reduction targets. In particular, the full-scope total includes unaffected responsibilities. R2 and DESIGN, not a line count, determine what may legitimately disappear.

## Compiler-resolved consumers

**Existing compiler evidence:** on the unchanged source tree at `1d724a5ed6199400efe68571c9d4ccc0b0fdd9d9`, `node_modules/.bin/tsc --noEmit --explainFiles` used TypeScript **7.0.2**. Count distinct resolved local importers from the `Imported via` entries within `src/`, `ui/src/`, `scripts/` and `tests/`; production/tooling and test counts are separate. Because the Git comparison confirms no source changes through the pinned HEAD, these prior compiler-resolved counts remain applicable. They were **not** independently rerun in this investigation.

| Resolved target module | Production/tooling importers | Test importers |
|---|---:|---:|
| `src/core/contracts.ts` | 116 | 42 |
| `src/core/canonical.ts` | 46 | 4 |
| `src/core/work-item-source.ts` | 26 | 23 |
| `src/core/authority-selection.ts` | 5 | 0 |
| `src/core/execution.ts` | 21 | 2 |
| `src/core/stage-admission.ts` | 31 | 12 |
| `src/core/workflow-observation.ts` | 12 | 0 |
| `src/shell/authority-bytes.ts` | 6 | 0 |
| `src/shell/sqlite.ts` | 38 | 42 |
| `src/daemon/approval-authority.ts` | 12 | 3 |
| `ui/src/useWorkItemObservation.ts` | 8 | 0 |

The existing compiler-resolved reverse-graph analysis found no cycle in its extracted local import graph, no outgoing local core edge outside core, and browser-to-backend imports directly into core only. Its fixture reachability counts are `tests/external-opencode-api.ts` 22, `tests/workflow-browser-journey.test.ts` 20, `tests/stage-readiness-repair.test.ts` 13 and `tests/convert-work-items.test.ts` eight (the last has one direct importer, `tests/workflow-r3-repair-review.test.ts`). Sets overlap. These findings do not prove semantic ownership, runtime reachability or absence of dynamic/resource coupling.

**Additional source-static survey at pinned HEAD:** relative `import`/`export from` specifiers were resolved by matching `.ts`/`.tsx` and `index` paths in the tracked tree. The survey observed 1,641 matched source edges, including 102 apparently type-only edges, plus five unresolved relative specifiers requiring non-TypeScript or syntax-specific inspection. This scanner is *not compiler resolution*. For example it identifies 142 direct source importers of `src/core/contracts.ts`, whereas the previous compiler report records 158 across production and tests; use the compiler values for dependency conclusions. Incoming/outgoing and type-only counts in the following responsibility table are **source-static exposure indicators only**, never evidence that a particular symbol or field is consumed. Reverse-graph transitive source-static exposure includes 177 importers reachable from `contracts.ts`, 156 from `work-item-source.ts`, 122 from `execution.ts`, 119 from `stage-admission.ts` and 92 from `sqlite.ts`; these values require a full compiler-resolved recount before being treated as authoritative.

## Evidence to collect per responsibility

### Exclusive primary-module baseline

The 65 named production modules are partitioned by *primary measurement custody*, not by asserted semantic exclusivity. A file also called from another responsibility is counted once here. Direct **in/out** is the number of distinct external `.ts`/`.tsx` modules with a locally matched source-static import edge to/from any group member (including tests on the incoming side). **Type-only in** is the analogous lexically classified subset. No group sum of in/out equals a distinct whole-program exposure count. Functional ownership is judged separately below.

| Responsibility and primary modules | Files | Physical lines | Control proxy | Max nesting proxy | In / out | Type-only in |
|---|---:|---:|---:|---:|---:|---:|
| Types, identity and SQLite (`core/contracts`, `core/canonical`, `shell/sqlite`) | 3 | 4,676 | 218 | 4 | 162 / 5 | 53 |
| Intake, source edits and custody (`core/work-item-source`, `shell/work-item-source`, daemon source/observation/documentation/artifact commands; Create/Queue/WorkItem workspaces) | 9 | 6,931 | 392 | 3 | 54 / 40 | 0 |
| Authority and R1 context (`core/authority-selection`, `shell/authority-catalog`, `daemon/authority`, `daemon/stage-prompt`) | 4 | 2,825 | 238 | 4 | 36 / 21 | 2 |
| R2 and registration (`core/governance`, `daemon/registration`) | 2 | 993 | 127 | 3 | 23 / 10 | 1 |
| PLAN tasks and coverage (`core/execution`, `ui/DocumentWorkspace`) | 2 | 2,166 | 255 | 4 | 25 / 18 | 0 |
| R3 review and publication (`core/stage-admission`, `daemon/stage-settlement`, `daemon/proposal-publication`, Readiness/Proposal Review) | 5 | 6,808 | 726 | 5 | 48 / 46 | 3 |
| Feedback, repair and observation (`core/workflow-observation`, `daemon/stage-feedback`, `daemon/stage-save`, `daemon/coordinator`, observation hook, Activity Workspace) | 6 | 3,690 | 366 | 3 | 51 / 51 | 5 |
| Stage orchestration, recovery and HTTP (`daemon/stage`, `daemon/runtime`, `daemon/server`) | 3 | 4,321 | 455 | 4 | 71 / 47 | 7 |
| Provider contract and transport (`core/provider-contract`, `shell/opencode-turn`, `shell/opencode`) | 3 | 3,397 | 233 | 3 | 24 / 7 | 3 |
| Sign-off/Approval (`daemon/approval-authority`, `ui/AcceptanceWorkspace`, `shell/authority-bytes`) | 3 | 3,051 | 284 | 4 | 20 / 34 | 0 |
| Execution, candidate and QA (`daemon/execution-turn`, `core/candidate-verification`, candidate proof/settlement/QA/validation, shell candidate/patch, terminal UI) | 9 | 6,221 | 616 | 4 | 24 / 42 | 1 |
| Historical conversion, installer and packaging (`installer`, `installer/legacy-conversion`, `shell/installer-database`, four release scripts and conversion script) | 8 | 6,444 | 712 | 4 | 3 / 26 | 0 |
| Git, project and setup recovery (`shell/documentation-git`, project/config/setup, `daemon/settings-readiness`, `core/lifecycle`) | 6 | 3,064 | 350 | 3 | 40 / 17 | 1 |
| Remaining editor and Workbench context (`ui/MarkdownSourceEditor`, `ui/WorkItemContext`) | 2 | 1,628 | 21 | 1 | 1 / 17 | 0 |
| **Affected union, each named module once** | **65** | **56,215** | **4,993** | **5** | *not additive* | *not additive* |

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
- **Confirmed current gaps:** layout and English-label interpretation as control inputs, R2 recommendation versus admission asymmetry, transient refusal display, two independent execution-origin projections, P3/P6 declaration ambiguity and conflicting P4/P5 editor guidance. The first five are code/contract-boundary findings as classified in R1; declaration/editor conflicts require their respective permanent owners. The proposed SQLite replacement is not evidence that current mandated file behavior is removable.
- **Still unmeasured at the required fidelity:** TypeScript-AST *per-function* branch points and decision nesting; compiler-resolved per-responsibility inbound/outbound, type-only/runtime and transitive graphs beyond the previous selected-module/fixture trace; actual dynamic/resource imports and exact independent consumer reach for those absent graphs. The source-static table cannot close those gaps. The current Codex workspace interface failed on file/status reads, and this GitHub connection has no local compiler execution path. Rerun `tsc --noEmit --explainFiles` at this exact HEAD and analyze the compiler import reasons for the complete affected set before treating the dependency matrix as an exhaustive architectural proof.
- **Runtime limits:** no operator event-store replay, browser timing reproduction, interruption test or installation recovery simulation was executed. The original incident evidence is retained as an observation, not relabeled as reproduced. No test or production files were changed, and no broad test campaign was run.
- **R1 decision boundary:** machine-readable SQLite revisions, portability, old-format retirement, authority declaration semantics and editor behavior need explicit R2/P3–P6 adoption before DESIGN can select the TO BE structure. No proposed deletion or duplication estimate here is a commitment.

**R1 Step 2 status:** exact physical-line inventory, scoped module baseline and independently traceable source-static complexity signals are established; the compiler-complete/function-AST dependency measurement remains an explicit R1 evidence gap. The package is suitable for reviewing confirmed findings, **not** for claiming complete architectural measurement or unconditional progression to R2. A later measurement must use this same pinned inventory or reconcile its source diff.

