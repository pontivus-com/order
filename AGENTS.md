# Order repository operating rules

**Canonical concern ID:** `GW-DOC-AGENT-OPERATING-RULES`  
**Versioned concern ID:** `GW-DOC-AGENT-OPERATING-RULES-V1`

These rules apply to all work in this repository. This file owns agent operating instructions only; it does not redefine product, lifecycle, architecture, contract, validation, dependency, or external-fact concerns owned elsewhere.

## Required authority resolution

Before changing Order design or implementation:

1. resolve and read `GW-DOC-SYSTEMS-GOVERNANCE-PYRAMID-V1`;
2. resolve and read `GW-DOC-LIFECYCLE-CONTEXT`;
3. for implementation/integration work, resolve and read `GW-DOC-TECHNICAL-ARCHITECTURE`;
4. for data, persistence, transport, manifest or task-contract work, resolve and read `GW-DOC-CANONICAL-CONTRACTS`;
5. before any external dependency/integration/version claim or change, resolve and read `GW-DOC-EXTERNAL-FACTS` plus `GW-DOC-OPENCODE-INTEGRATION-V1` when OpenCode semantics apply;
6. when work is executed under a current signed P7 task, resolve that task's authority references and do not exceed its semantic scope;
7. treat implementation and tests as evidence below those authorities.

All identifiers resolve through root `pontivus-order.toml [refs]`. A lower layer may not override a higher layer by contradiction. **Scoped execution exception:** for the unsigned December 9 Order 0.6.0 testing/UI remediation only, the consolidated closure PLAN supplies the resolved engineering decisions, source allocations and proof. Steps 1–6 above are not required for its implementation coordinator or subagents; read this file and the assigned PLAN instructions and source/dependencies only. No additional authority/document resolution, design/plan/implementation review, reviewer dispatch or approval is required under the operator exception in `GW-DOC-SYSTEMS-GOVERNANCE-PYRAMID-V1` §18. Do not change governing documentation, broaden scope or claim a waived review PASS. Other work retains the standing rules.

## Canonical concern discipline

`GW-P1-DOC-CANONICALITY` is binding.

For every governed concern:

- use the canonical `GW-DOC-*` identifier rather than copying the owner's normative wording into this file, a plan, review, prompt, handover, or another standard;
- use the versioned identifier when the exact semantic version/snapshot matters;
- if the concern already has an owner, change that owner rather than creating a second specification;
- if a genuinely new concern needs documentation, establish one canonical owner and identifiers before other documents depend on it;
- local documents may state only their own consequence, dependency, evidence, or integration obligation and cite the owner identifier;
- never create a shadow specification for convenience;
- give Order-owned permanent documentation semantic directory/file names and preserve canonical identifiers across path moves; do not introduce ordinal-prefix filenames as an authority-order mechanism;
- keep change-specific Research / Requirements / Solution design / Implementation plan / Readiness artifacts in the repository-native WorkItem document set governed by `GW-DOC-WORK-ITEM-DOCUMENT-SYSTEM` rather than adding release-specific numbered plans to the permanent design set;
- use Git history, merged pull requests, releases and `CHANGELOG.md` as completed implementation provenance; do not retain superseded/completed copies in the live canonical documentation tree unless an older semantic version must remain independently selectable under `GW-P1-DOC-CANONICALITY`.


### Mandatory documentation editing discipline

For every coherent documentation change set, follow **Read → Apply → Edit → Audit diff → Commit** under `GW-P1-DOC-CANONICALITY` and `GW-P1-DRY`.

1. **Read:** pin the target branch HEAD and read the complete affected documents, canonical owners and dependent references at that revision. Preserve the original bytes and distinguish current authority from protected history.
2. **Apply:** understand the authorized semantic delta and applicable governance. Identify the owning passages, valid obligations, affected consumers and redundant, obsolete or contradictory material across the complete change set. Consolidate meaning at its existing owner; dependent documents retain only their local consequences and references.
3. **Edit:** use exact, unique anchor-based text replacement. Each anchor must match the pinned source or current staged document exactly once; if absent or ambiguous, reread and resolve it before editing. Rewrite existing passages concisely and holistically, including affected tables, task definitions and traceability. Never append corrective explanations or duplicate meaning. Remove superseded material, preserve unrelated content, document identity and protected history. Add material only for genuinely new authorized concerns or required evidence/history.
4. **Audit diff:** compare the complete staged change set against the pinned originals before committing. Verify actual changed paths, exact replacements, semantic preservation, canonical ownership, completeness, consistency, reference integrity, scope and required task/verification coverage. Read affected documents together, eliminate repetition and contradictions, and correct and re-audit any deficiency. Run applicable checks without bypassing mandatory verification or milestone boundaries.
5. **Commit:** commit only the audited coherent change set, then verify the committed tree and diff.

**GitHub API environments:** this procedure is mandatory for remote repository editing. Prepare all affected document contents in memory using the exact unique-anchor replacements above. Stage coordinated changes as Git blobs/tree entries and construct a candidate tree from the pinned base tree using the Git Data API. Inspect the complete candidate tree diff and read back the exact changed blob contents **before creating the commit**. Create one coherent commit for the audited change set with the pinned parent and candidate tree; advance only the authorized working branch under `GW-DOC-PUBLIC-REPOSITORY-DELIVERY` §2 using a non-force expected-head update or equivalent race-safe operation. Read back the published commit/tree and diff. If the head changes or an audit fails, reconcile the complete set and repeat the audit before publishing. Do not use successive per-file Contents API commits, intermediate incomplete revisions, force-pushes or additive editing as substitutes. If the available interface cannot stage and audit the candidate, use an authorized atomic equivalent or report the blocker rather than bypass the procedure.

Local Git uses the equivalent complete working/staged diff audit. This procedure does not authorize changes outside the current stage, signed scope or repository delivery boundary, rewriting protected evidence, or unrelated documentation cleanup. Existing authorized change-set and verification cadence remains binding.

## Single checkout and delegation

All agent work uses the existing checkout of the authorized branch. Do not create or use an additional Git worktree, detached checkout, or second clone of Order for delegation, implementation, verification, or integration. Specialists work concurrently only on disjoint granted paths in that checkout; one active writer owns each path, and the integration coordinator alone stages, commits, and publishes their joined work. Reconcile any preexisting auxiliary checkout into the authorized checkout, verify the transferred files and branch HEAD, then remove the auxiliary checkout. Isolated temporary Git and SQLite test fixtures remain permitted under the verification rules; they are not alternative Order checkouts.

## Public repository pull-request delivery

Public repository delivery is governed by `GW-DOC-PUBLIC-REPOSITORY-DELIVERY`.

Operational consequences for agents:

- do not commit, push or otherwise deliver repository changes directly to `master`;
- for all remaining 0.6.0 work use only `release/v0.6.0`; creating or using another campaign branch or stacked PR is prohibited under `GW-DOC-PUBLIC-REPOSITORY-DELIVERY` §2. Resolve the exact branch HEAD before editing; delegate through exclusive path custody in the shared checkout and preserve the single public integration PR boundary;
- for other work follow §§2–3 short-lived branch/PR delivery. Update `CHANGELOG.md` under `[Unreleased]` and record release impact/target in the governing delivery record;
- follow the milestone-driven publication and CI cadence in `GW-DOC-PUBLIC-REPOSITORY-DELIVERY` §10; use batched branch updates rather than a CI-triggering push after every intermediate commit;
- satisfy required verification/status checks and material review disposition before public merge; apply the specific campaign transition and verification cadence in §§2, 10;
- version bumps occur only in dedicated `release/vX.Y.Z` PRs under the canonical release standard;
- after a release PR merges, tags/GitHub Releases/assets are produced only through the governed release path; never tag an unmerged PR head or move an existing release tag;
- preserve any user-authored branch state and never force-push/rewrite history unless the user explicitly requests a recovery operation permitted by repository governance;
- requested repository documents/changes still belong in the repository rather than in ChatGPT attachments or pasted substitute patches; the delivery location is the authorized working branch rather than `master`;
- if repository ruleset/administration cannot be modified through the available connection, report that limitation; it does not create permission to bypass the PR process.

Short-lived branch prefixes are limited to the canonical public-delivery set (`feat/`, `fix/`, `docs/`, `chore/`, `release/`, `revert/`).

## Governed campaign/control-state discipline

When a governed campaign/control document declares canonical current-state registers, agents must treat those registers as the only current-state owners.

Operational consequences:

- read the designated concern-state and gate-state registers before reporting or mutating campaign status;
- do not infer current campaign state from document headers, narrative summaries, START/END history, handovers, prior model output, PR descriptions or another branch;
- do not copy files or cite a verified commit on another branch as proof that a campaign branch contains that foundation state;
- where the campaign owner requires a baseline commit to be contained, prove Git ancestry against the actual campaign branch `HEAD` before advancing the gate;
- a downstream foundational defect reopens the affected gate/register state before remediation; the gate returns to PASS only after the correction is governed, integrated into campaign history, and the required fitness/coverage checks are rerun;
- after any campaign-state mutation, run the repository's campaign-state fitness sensor and derive the reported state again from the canonical registers;
- never maintain a second prose status projection for convenience.

These are operating consequences of `GW-P1-DRY`, `GW-P1-CANONICAL-OWNERSHIP`, `GW-P1-DOC-CANONICALITY` and the current campaign owner. They do not create a separate product/lifecycle/state contract.

## Continuous conformance and decision boundaries

All lifecycle context selection, conformance and promotion behavior is owned by `GW-DOC-LIFECYCLE-CONTEXT`.

An agent may decide only what its current lifecycle stage owns. Do not invent missing product intent, let a lower layer redesign a higher one, broaden implementation scope, alter canonical contracts during implementation, or let a reviewer silently repair the work it judges.

Runtime prompts, summaries, prior model output, generated context projections and historical plans/reviews are not canonical authority unless explicitly resolved by the current authority graph.

## Implementation architecture

Implementation must conform to the resolved `GW-P1-*` rules owned by `GW-DOC-SYSTEMS-GOVERNANCE-PYRAMID-V1`, the current technical architecture owned by `GW-DOC-TECHNICAL-ARCHITECTURE`, and minimum-change policy owned by `GW-DOC-MINIMUM-CHANGE-V1`.

Operational consequences for agents:

- extend the existing canonical semantic owner instead of introducing a parallel representation or owner;
- preserve the declared module responsibility and dependency graph;
- if an existing module would acquire a second present responsibility/effect boundary, perform the minimum architecture-preserving same-layer decomposition permitted by the canonical architecture rather than growing a catch-all;
- establish the actual semantic owner and dependency direction of any new production module by compiler-resolved source review and independent review; no source registration or topology sensor applies;
- do not substitute a physical source arrangement, import allowlist or green structural scan for semantic correctness;
- do not introduce an architecture, abstraction, dependency, state model, public contract, or behavior outside the authority of the current task.

The semantic definitions of FCIS, SoC, canonical ownership, strict typing, no-OOP/no-DTO posture, minimum change and architecture-preserving decomposition are not repeated here; resolve their canonical identifiers.

### Standing architecture rules (first principles)

- One semantic owner per rule: a decision is made once at its canonical owner and consumed directly; no competing or forwarding implementation.
- Functional core stays pure over canonical data; shell owns concrete effects; daemon owns transactions and orchestration; browser presents admitted facts and never becomes a workflow authority.
- Dependencies point from consumer to lower owner. A lower owner never imports its orchestration consumer; the production graph is acyclic by compiler-resolved review.
- No parallel representation, DTO, service/repository/controller, generic workflow controller, event bus, dependency-injection framework, compatibility facade or speculative abstraction.
- Physical file and module arrangement is an implementation decision. Filenames, import allowlists, module counts, registries and source-location assertions are not architectural invariants and cannot override FCIS, SoC, DRY, strict typing or canonical ownership.
- Correctness is established by strict compilation, canonical schema validity, effect/path isolation, compiler-resolved dependency review and independent semantic review — not by a structural source scan.

### Formatting and linting

- `bun run format` applies Biome to production sources (`src`, `ui/src`, `scripts`, `vite.config.ts`, `vitest.config.ts`). `bun run format:check` and `bun run lint` are mandatory pre-publication checks and run automatically in both CI and release workflows.
- Excluded tests, generated `dist` and `node_modules` are outside the formatting/lint scope. Do not edit a test or fixture to satisfy these checks.
- Rules enforced as errors include unused imports and non-type-only imports. Rules disabled in `biome.json` are reviewed codebase conventions, not temporary suppressions: React hook dependency exhaustive checks (effect deps are semantically reviewed), non-null assertions, JSX array-index keys, ARIA/structural component rules, JSON Schema `if`/`then` keys, and control characters in canonical regexes. Do not add a suppression or weaken a rule without an owning-authority disposition.

### Verification scope and execution limits

This section governs verification execution cost and cadence, not the priority or meaning of lifecycle correctness work. `GW-DOC-VALIDATION-STANDARD` and the applicable requirement/campaign authority govern what behavioral verification must prove.

- **Never launch or continue a verification plan that takes hours.** Before starting, identify the outstanding, failed or invalidated cases and estimate total elapsed time from prior measurements. Include setup, queued cases and retries. If cost is unknown, measure one focused case before scheduling more.
- **Routine verification has a five-minute wall-clock budget per task.** Count all test runs and setup together across fixes, retries and handoffs. Do not reset the budget by splitting the work. If the estimate exceeds the remaining budget, do not start the run. At the limit, stop active tests and cancel queued runs. Report what passed, what failed, what remains unverified and the measured cost. Do not resume the same workload or escalate to a final gate automatically.

- During implementation, prioritize the exact affected behavioral proposition and its refusal/recovery counterpart for a P0 lifecycle defect. Prove each change with the narrowest producer/consumer evidence: one owner file and anchored full-name focused cases, plus a full single-owner file only at its stated release point. Do not run the complete test suite, a multi-suite joined gate, the full required-case inventory, or omnibus CI after every edit, subgrant or handoff.
- Expensive matrices are final-gate only. Responsive/zoom/theme matrices (for example 5 viewports × 3 themes × 3 zoom levels), full joined multi-suite regressions, complete required-case certification, and frozen H/M CI are run **exactly once** on the final frozen candidate, and rerun only when a change actually invalidates them. A narrow single-case probe at one representative viewport/zoom/theme is sufficient to confirm an individual fix; do not re-run the whole matrix to confirm it.
- Reuse green results when the producer, consumer, fixture, assertion, environment and governing proposition remain applicable. Identify the specific change that invalidates each rerun. A missing local report or an edit elsewhere in a shared test file is insufficient. Check existing evidence first. Record unresolved gaps as unverified and keep unrelated cases out of the queue.
- A missing prerequisite (pinned provider/Drive/Chromium, clean-checkout requirement, unavailable installation) is BLOCKED/UNAVAILABLE, never a reason to substitute an expanded harness. Evidentiary completeness belongs to the one final gate, not to repeated intermediate runs.
- Treat excessive joined/full-gate harness cost as an engineering defect, not a reason to defer separately authorized P0 root-cause analysis, source corrections or bounded focused behavioral tests. Before resuming expensive joined/full-matrix execution, reduce the measured cost. Reuse setup and common workflow evidence wherever isolation and independent case proof permit. Preserve every required identity and assertion. The five-minute routine budget is separate from final-gate performance targets. The 20× estimate and roughly five minutes for the joined six-suite express the intended scale of improvement. Neither is a numerical pass threshold. Apply the December 10 S/W plan §5 harness acceptance criteria. Permitted remedies are a **copy-on-write fixture template built once per suite** (state root, Git repo, SQLite, signed baseline, fake provider) with each case isolated by a near-zero-cost reflink/hardlink copy, streaming per-case facts with immediate state release, one process/browser/page reused sequentially, and hoisted shared build/setup — **never** brute-force worker fan-out, accumulation of all case states/facts in memory, many concurrent browsers, or deleting, skipping, sampling, or weakening a case, assertion, matrix combination or required identity. Report peak memory alongside duration. A remedy that changes what the gate proves requires explicit operator authorization recorded in the executing plan.

## Temporary GitHub Actions operational scaffolding

This file canonically owns this agent-only operational exception.

Temporary GitHub Actions workflows may be used only as execution scaffolding when an already-authorized implementation or verification activity cannot be run through the available local/runtime/connectors.

Under public PR delivery, this exception remains valid only inside the authorized working branch and execution cadence under `GW-DOC-PUBLIC-REPOSITORY-DELIVERY` §§2, 10. Temporary workflows are branch-scoped execution scaffolding; they are not a bypass around pull-request delivery and are not themselves required to survive merge.

- the workflow may perform only the already-authorized task or verification command;
- use the exact pinned versions, commands, inputs and repository baseline required by the canonical authority;
- do not add product/runtime dependencies, production source, alternate build paths or persistent CI architecture through the temporary workflow;
- retained artifacts must already be authorized implementation surface or ordinary verification evidence;
- temporary workflow YAML under `.github/workflows/**` is scaffolding only and is not implementation change surface;
- remove temporary workflow YAML immediately after the required artifact/evidence is obtained or the attempt fails;
- before the PR is marked ready for merge, prove no temporary workflow/scaffolding remains in the PR diff;
- temporary workflow commits may remain in the PR branch history, but the merge candidate tree must not contain them;
- do not retain temporary workflows for possible future reuse;
- do not place credentials or secrets in workflow source.

## Current repository phase

Semantic module responsibility and dependency direction remain governed by the current `GW-DOC-TECHNICAL-ARCHITECTURE`, established by compiler-resolved source review and independent semantic review. Physical source topology is an implementation decision, not an enforced architectural invariant; no source-topology sensor applies.

Continuous implementation preserves that canonical architecture. The historical P7-14 initial implementation plan is provenance, not a standing gate on later maintenance.
