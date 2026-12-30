<!-- Order template: defect-plan-v2; authority: GW-DOC-LIFECYCLE-CONTEXT-V2, GW-DOC-CANONICAL-CONTRACTS-V2, GW-DOC-SPECIFICATION-STANDARD-V2, GW-DOC-SYSTEMS-GOVERNANCE-PYRAMID-V1, GW-DOC-WORK-LIFECYCLE, GW-DOC-LIFECYCLE-CONTEXT, GW-DOC-TECHNICAL-ARCHITECTURE, GW-DOC-CANONICAL-CONTRACTS, GW-DOC-WORKBENCH-UX, GW-DOC-MINIMUM-CHANGE, GW-DOC-VALIDATION-STANDARD, GW-DOC-AGENT-OPERATING-RULES, GW-FR-096-LIFECYCLE-AUTHORITY-DISPOSITION, GW-FR-098-READINESS-AUTHORITY-TOPOLOGY-REVIEW -->
# Implementation plan for workflow integrity through Readiness

**Unsigned execution plan** · [Work request](work-request.md) · Order 0.6.0 · `release/v0.6.0`

The highest-risk defect is a consent error. A reviewer can propose adding a project requirement binding. Choosing **Advance** can write that binding even though the human never chose **Accept findings**. Fix the selection of authorized effects first. Then align the evidence used to enable, execute and recover each decision.

All line references use `3c64ca3938911d5b88416376b353aec738c0f297`. The findings below come from production source inspection. The verification cases describe future observations.

## Root-cause remediation tasks/dependencies/objectives

Sections A–D explain the defects. The four task IDs below assign the changes by independently verifiable behavior. The canonical block owns exact file scopes and gate bindings. Each row limits edits within those files. Under GW-DOC-CANONICAL-CONTRACTS §7 every task starts from the same Approval baseline.

| planTaskId | Independent on Approval.baselineCommit | Task-local refs/concern scope | Ordering-only dependsOn + rationale | Physical forecast + semantic owner/effect boundary | Independent gateIds/validation + safe overlap |
|---|---|---|---|---|---|
| R3-ACTIONS | Yes | A, B citations and R3 coverage, D R3 observation and dispatch | None | Core publication selection, daemon proof and settlement, R3 actions in the two workspaces | Registration, consent and recovery gates. Run first among shared writers. |
| AUTHORING-PROOF | Yes | B upstream validation, D upstream feedback | R3-ACTIONS serializes shared settlement and Activity edits | R2, DESIGN and PLAN branches only, plus the shared refusal notice | Intent and registration gates. Exercise pre-R3 documents without a reviewer. |
| REVIEW-CURRENCY | Yes | C and D decision visibility | AUTHORING-PROOF serializes remaining settlement edits | Core target currency, unreachable artifact assignment and WorkItem decision controls | Readiness UI and review gates. Use an already settled CLEAR review for provider loss. |
| PLAN-INSPECTION | Yes | D authoring Plan inspection | None | DocumentWorkspace task inspection only | Document review and delivery boundary gates. Disjoint from the other writers. |

Dependencies prevent simultaneous edits to shared files. No task imports another candidate's changes. Keep existing call signatures between tasks. If a correction requires another candidate's implementation, stop for replanning under §7. Do not duplicate its logic.

### A. Restrict publication to the human decision

**Defect.** `src/daemon/stage.ts:2206–2227` sends every accepted proposal through ordinary adoption. In `src/daemon/proposal-publication.ts:818–884` the presence of registration data controls staging, intent, publication and preparation of an R2 context. The proposal can be R3. When the declared source already matches, `src/daemon/registration.ts:138–150` can write the manifest. When it needs an unapplied R2 edit, publication can fail after writing the review.

**Change.** At the existing publication policy in `src/core/stage-admission.ts:1321–1329`, select the proposal's registration only for R2 REVIEW or R3 REPAIR. Use this one selection in `publicationPaths` and the daemon. Keep the full immutable proposal for inspection, revision hashing and consent.

| Action | Files eligible for publication | Consequence |
|---|---|---|
| R2 Advance on a proposal | Reviewed R2 and its explicitly accepted registration | Resolve the resulting P3 inputs for Design |
| R3 Advance | Reviewed R3 only | Select AWAITING_SIGNOFF against the current upstream package |
| R3 Accept findings | Accepted changed owners and authorized registration | Record the set receipt, stay in R3 and start one independent review |

Use the selected registration for source and manifest guards, staging, intent construction, inspection and publication. In `src/daemon/registration.ts:94–150` compare intent presence and digest with that selection. Reading the raw registration here would reject a valid review-only intent. Prepare R2 registration dependencies only for R2 adoption. Preserve R3 decision-bound dependencies at `stage-settlement.ts:1156–1158` and the sign-off comparison in `approval-authority.ts:1046–1058`.

On continuation and restart (`stage.ts:2174`, `proposal-publication.ts:942–1031`, `runtime.ts:262`) derive the operation from the existing ordinary or set intent and verify its corresponding human decision or findings consent. Reject a conflicting intent before another write. Preserve custody of unresolved targets and historical evidence. Never infer consent from files already on disk.

### B. Validate the material selected for each decision

**Defect.** `src/core/stage-admission.ts:1593–1629` requires an exact base for each cited owner. Preview and consent provide those bases. Eligibility and Advance call the validator with an empty default map (`src/daemon/stage-settlement.ts:168–171,1041–1048`). Every nonempty deviation therefore fails even when the current delivery package is valid.

**Citations.** Reuse the admitted R3 edit bases from `src/daemon/proposal-publication.ts:111–163` and the exact read, hash and decode checks in `stage-settlement.ts:627–705`. Resolve each citation against its original owner for observation and submission. Reject drift, missing owners, invalid ranges and unchanged cited sections. Keep the proposed replacement separate from the current delivery package.

**Requirement identity — preservation only.** Verify that `requireEligibleRegistration` protects existing publishing R2 bindings and checks additions against the resulting source bytes (`src/core/governance.ts:486–541`). Confirm REFERENCE and DELTA resolution at R2 acceptance and Design entry (`src/daemon/authority.ts:315–354`). Leave these validators unchanged unless a concrete publication path admits an invalid binding. In that case record the path, offending bytes and missing check, then correct only that caller or existing owner. A's consent fix remains required. Do not reconstruct registration history, scan unrelated sources or promote LOCAL rows.

**Coverage.** Use `requireRequirementCoverage` for Design and `validateTaskDefinitions` for Plan and R3. Use REVIEW for Plan authoring and the proposed corrected package. Use DELIVERY for the current package at R3 Advance and final approval. An empty task block may survive document review. A proposed task cannot satisfy current delivery admission.

### C. Separate assessment currency from conversational consent

**Defect.** `src/core/stage-admission.ts:1115–1144` uses `readinessAssessmentIsCurrent` for Advance. That function at lines 1758–1800 requires RUNNING, OPEN and a final message. `ui/src/WorkItemWorkspace.tsx:604,1952` also suppresses Advance using that result. The artifact branch in `stage-settlement.ts:915–930` cannot pass the core R3 target check.

**Change.** Extract the shared current assessment checks from `readinessAssessmentIsCurrent`. Prove the unique unsuperseded proposal in the selected decision epoch and linked lineage, unchanged material and no intervening invalidation or unsettled effect. Keep the existing rejection of stale reviews after a failed revision or repair. Apply the following additional checks at their respective owners.

| Operation | Evidence and admission |
|---|---|
| Accept findings | Require the settled OPEN interaction, complete FINDINGS revision, no pending question and exact consent under §11.2. Validate the resulting set with B even when the current package fails delivery. |
| Advance | Require the exact reviewed R3 proposal and B's current delivery proof. Neither the advisory verdict nor a live provider session supplies authority. Preserve explicit Return. |
| Final approval | Retain the existing signed-closure and execution checks. No authoring action creates an Approval. |

Keep `decisionTargetIsCurrent`'s rejection of a bare R3 artifact. Remove the unreachable R3 artifact assignment at `stage-settlement.ts:930`. Preserve ordinary upstream artifact acceptance and the reviewed R3 identity created from the accepted proposal. A retained file or prior receipt cannot reinstate a superseded review.

### D. Present the correct proof for each action

**Defect.** `src/daemon/stage-settlement.ts:154–195` applies delivery admission to R3 proposal observation. `ui/src/useWorkItemObservation.ts:140–187` verifies revision and base bytes, but `ReadinessWorkspace.tsx:699–714` submits repair without matching §18 eligibility. Sharing the current delivery check would block the correction that makes delivery possible.

**Shared observation.** The §18 query has no action selector. Preserve its parameters and unchanged CREATED response. Share the daemon's read-only proposal proof across both commands. Bind it to the proposal, current Run and sequence, consume the existing stage decision owner and discard superseded observations. Select publication availability from A for the operation being proved. A conflict confined to one operation must never authorize or veto the other.

**Accept findings.** For R3 FINDINGS use the existing §18 query to prove every proposed member, its current base, the resulting package under REVIEW and REPAIR availability. Require matching success in `ReadinessWorkspace.tsx:699–714` before consent. Retain the diff, manifest freshness and unsent-message guards. Repeat the proof under the set guards. An empty current PLAN cannot prevent a valid correction.

**Advance.** In `ActivityWorkspace.tsx:237–254,320–330` remove the R3 FINDINGS dependency on the repair query from both enablement and dispatch. Use C's current decision in `WorkItemWorkspace.tsx:1952`. For this branch run the matching §18 proof inside `submitStageDecisionUnlocked` before recording ACCEPT, with the exact R3 target, REVIEW publication availability and DELIVERY validation of the current package. Refuse on any shared identity or citation drift. Do not require the proposed corrections to be publishable. Preserve the existing query for CLEAR and other proposals. Surface refusals for all stages, including Design and Plan (`ActivityWorkspace.tsx:501–511`).

**Plan inspection.** `ui/src/DocumentWorkspace.tsx:633–645,806–814` omits the validation purpose, so `src/core/execution.ts:703–715` defaults to DELIVERY. Pass REVIEW when inspecting an authoring Plan. Show “No implementation tasks delegated” for a valid empty block and preserve errors for malformed material. Keep the empty-plan blocker on Advance using the existing pure DELIVERY check against admitted current PLAN bytes. Missing bytes cannot prove eligibility. Preserve final approval checks.

Reuse B's read-only checks for R2, Design and Plan proposals in the observer and at submission (`stage-settlement.ts:960–1049`). Artifact targets have no proposal proof. Show admitted blockers and leave final validation to the command. Keep `prepareOutputContext`'s retention pass (`authority.ts:1200–1233`), publication and provider effects out of observation. Recheck source, sequence, bases and effect drainage before commit.

## Requirement/design traceability

| Work | Canonical owner | Existing implementation to preserve |
|---|---|---|
| A, C | GW-DOC-WORK-LIFECYCLE §2, GW-DOC-CANONICAL-CONTRACTS §§11.1–11.2, GW-DOC-WORKBENCH-UX §14.6 | Human phase decisions in `src/core/lifecycle.ts:226–256` and separate repair consent in `src/daemon/stage-settlement.ts:708–812` |
| B, D | GW-FR-096-LIFECYCLE-AUTHORITY-DISPOSITION, GW-DOC-CANONICAL-CONTRACTS §§37.2, 37.4 | Coverage and REVIEW/DELIVERY distinction in `src/core/execution.ts:657–715` and `src/daemon/approval-authority.ts:665–698` |
| B, C | GW-FR-098-READINESS-AUTHORITY-TOPOLOGY-REVIEW, GW-DOC-LIFECYCLE-CONTEXT §7 | Scope evidence, complete revision selection, revalidation and independent reassessment |
| A, D | GW-FR-207-PROPOSAL-AUTHORITY-BOUNDARY, GW-DOC-CANONICAL-CONTRACTS §18 | Exact proposal observation and separate publication consent |

## Module ownership/decomposition constraints and architecture-feedback checkpoints

Follow GW-P1-FCIS, GW-P1-SOC and GW-P1-DRY under GW-DOC-TECHNICAL-ARCHITECTURE §7. Core decides eligibility and authorized effects from canonical data. The daemon obtains exact bytes and manages transactions. Existing shell functions perform writes. The browser presents decisions. Review compiler-resolved dependencies when extracting shared logic and confirm that no policy is copied into the UI.

## Expected production and test/validation surface

Only the exact paths in each task's scope are writable. Keep source and Save handling, lifecycle transitions, approval, contracts, registration validation, task parsing, test fixtures and gate definitions outside the change. Report an uncovered bypass or required out-of-scope change to its owner before widening scope. No test edits are allocated.

## Incorrect behavior to delete/replace

Remove unconditional registration effects from ordinary R3 adoption, empty-base citation checks, duplicate live-conversation gates on Advance and separate implementations of material eligibility. Keep mutation-time rechecks. Retain the current semantic review of applicability, exclusions and task relevance in `src/daemon/stage-prompt.ts:255–268`. A prompt cannot enforce publication permissions.

## Completion evidence

For each case below record the selected decision, phase, affected file hashes and relevant event or receipt identities before and after. For a refusal verify absence of unintended writes and phase changes. Report checks actually performed and any unverified cases. Review the integrated diff against GW-DOC-MINIMUM-CHANGE and record release impact for 0.6.0 when implementing.

## Minimum-change forecast

One coordinated change across core, daemon and workbench. No new persistent state, manifest format, provider protocol, compatibility path, workflow controller or separate requirement registry. Preserve final approval and signed execution. Do not broaden this work into installer, post-approval execution or unrelated UI changes.

## Verification contract including reproduction/regression/preservation

Apply GW-DOC-AGENT-OPERATING-RULES. Gate IDs below resolve through `pontivus-order.toml`. Run only authorized checks. No test execution or authoring is requested now. Each task requires typecheck and build on its candidate. At each change of owner check types and review the dependency direction before proceeding. Reuse unchanged results only for identical material.

| Task | Ordered changes and architecture checkpoints | Required observations from the matrix |
|---|---|---|
| R3-ACTIONS | Select effects, check guards and recovery against that selection, bind exact citation bases and both command proofs, then wire the R3 controls. Confirm the observer performs no writes. | Registration alone, Citation alone, Combined, Correctable package, Correction unavailable, Registration consent, Interrupted publication, Reassessment |
| AUTHORING-PROOF | Share existing upstream validation between observation and command without retaining artifacts during reads. Then expose refusals inline. Compare the same bytes and source identity at both boundaries. | Intent and Save, Authority, Coverage |
| REVIEW-CURRENCY | Separate core identity from conversational consent, remove the dead assignment, then consume the core decision in the workbench. Check that invalidated lineage remains unusable. | Dialogue, Provider loss |
| PLAN-INSPECTION | Select REVIEW at inspection and render the valid empty state. Verify that no delivery admission call changes. | Plan inspection, Execution boundary |

For each criterion retain the bound gate results and independent review of the exact candidate against its assigned observations. Existing gates provide partial evidence. Require direct evidence for uncovered outcomes, including the two independent actions, refusal parity, provider loss and the empty viewer. A build alone cannot prove them. Identify any unavailable proof before sign-off and keep the criterion open. No new gate or harness is authorized.

| Case | Setup and action | Required observation |
|---|---|---|
| Intent and Save | Discuss an extra effect in Research, create a document, then save a revision against its expected hash | Work request remains unchanged. Save replaces the document identity, retires the superseded draft and leaves the phase selected. Stale writes fail. |
| Authority | Replace a selected publishing R2 while retaining its existing binding. Remove or duplicate the bound declaration. | Reject before publication. Restoring one declaration permits reuse in Design. Unrelated LOCAL rows stay private. |
| Coverage | Omit an applicable key from Design, then put it only in the header of a nonempty Plan | Observation and submission identify the affected owner. Restoring the Design key and responsible task binding clears the defect. |
| Registration alone | Advance a valid package with only a proposed binding for an unchanged source | Only R3 publishes. The intent omits registration. Manifest and upstream hashes remain identical through retry. |
| Citation alone | Advance with a valid deviation and replacement, then separately try a changed citation base | Valid evidence permits Advance without applying the replacement. Drift refuses before mutation. |
| Combined | Advance with both findings on a valid package | Select AWAITING_SIGNOFF with the reviewed R3 and original upstream dependencies. No manifest write, repair receipt, reassessment or Approval. |
| Correctable package | Current PLAN lacks delivery tasks. A complete correction supplies requested work. | Advance fails. Matching repair eligibility permits Accept findings. Approval remains unavailable. |
| Correction unavailable | Keep a valid delivery package and current evidence. Make only a proposed correction target unavailable for writing. | Accept findings is unavailable. Advance can publish the review alone. A conflict on the review target itself still prevents Advance. |
| Registration consent | Accept a set registering a declaration in an edited R2 | Publish all accepted changes with the resulting digest. Record unchanged dependents requiring revalidation without rewriting them. |
| Dialogue | Explain, replace, ask a question and attempt stale acceptance | Explanation preserves the revision. Replacement supersedes it. Outstanding input, failed updates and stale observations prevent correction consent. |
| Provider loss | Lose the provider after a settled current review | Proven reviewed material remains eligible for human Advance. A retained file without that current proposal is refused. |
| Interrupted publication | Interrupt a set after one write and retry identical consent | Resume outstanding effects without new consent. Reject foreign bytes. Settle one receipt with exact dependency edges. |
| Reassessment | Interrupt after settlement before successor admission, then recover twice | Invalidate the previous assessment. Start one independent review with fresh context. Remain in R3 and preserve history. |
| Plan inspection | Open a valid document-only authoring Plan with zero tasks, then inspect a malformed task block. | The first shows no delegated tasks without an inspection error. The second reports the invalid block. Neither qualifies for delivery. |
| Execution boundary | Review a procedure with zero tasks, then a mixed request delegating one deliverable | Document review can clear and remain interactive. Empty delivery admission fails. Only the requested deliverable receives tasks. Advance never starts execution. |

For recovery compare the original consent, resulting bytes and dependency edges through `src/daemon/authority.ts:1100–1195`, `src/daemon/proposal-publication.ts:718–770` and `src/daemon/stage.ts:1142–1246`. Use existing settlement proofs. Do not replay preview on partially published files or add a parallel validator.

**Evidence limits.** Compare Advance and Accept findings on equivalent starting material. Registration and recovery gates exercise the consent path. Inspect the ordinary Advance intent and unchanged manifest separately. The R2 intent gate checks source binding. Compare observer and command refusals on the same incomplete Design and Plan to establish parity. The review gate exercises successor failure. Verify provider loss after an already settled assessment separately. Document-review and delivery gates check the execution boundary. Inspect the authoring viewer itself for both empty and malformed blocks.

## Canonical order-tasks block

These definitions replace the planning-only block. Execution remains subject to review and final approval of the exact package.

```order-tasks
{
  "version": 1,
  "tasks": [
    {
      "id": "R3-ACTIONS",
      "objective": "Bind R3 observation, consent, publication and restart to the selected action. Prove citations against original bytes. Advance publishes only the review and validates current delivery. Accept findings alone publishes corrections and permits one reassessment.",
      "dependsOn": [],
      "scope": [
        "src/core/stage-admission.ts",
        "src/daemon/proposal-publication.ts",
        "src/daemon/registration.ts",
        "src/daemon/stage-settlement.ts",
        "ui/src/ActivityWorkspace.tsx",
        "ui/src/ReadinessWorkspace.tsx"
      ],
      "exclusions": [],
      "changeSurface": [
        "src/core/stage-admission.ts",
        "src/daemon/proposal-publication.ts",
        "src/daemon/registration.ts",
        "src/daemon/stage-settlement.ts",
        "ui/src/ActivityWorkspace.tsx",
        "ui/src/ReadinessWorkspace.tsx"
      ],
      "concernIds": ["core", "daemon", "ui"],
      "authorityRefs": ["GW-P1-FCIS", "GW-P1-DRY", "GW-DOC-TECHNICAL-ARCHITECTURE", "GW-DOC-CANONICAL-CONTRACTS", "GW-DOC-WORK-LIFECYCLE", "GW-DOC-LIFECYCLE-CONTEXT", "GW-DOC-WORKBENCH-UX"],
      "acceptanceRefs": ["GW-FR-207-PROPOSAL-AUTHORITY-BOUNDARY", "GW-FR-098-READINESS-AUTHORITY-TOPOLOGY-REVIEW"],
      "gateIds": ["typecheck", "build", "r3-registration", "r3-rp-consent", "r3-registration-recovery", "r3-mixed-scope", "r3-rp-review"],
      "operationIds": [],
      "criterionProofs": [
        {"acceptanceRef": "GW-FR-207-PROPOSAL-AUTHORITY-BOUNDARY", "targets": [{"kind": "GATE", "id": "r3-registration"}, {"kind": "GATE", "id": "r3-rp-consent"}, {"kind": "GATE", "id": "r3-registration-recovery"}]},
        {"acceptanceRef": "GW-FR-098-READINESS-AUTHORITY-TOPOLOGY-REVIEW", "targets": [{"kind": "GATE", "id": "r3-mixed-scope"}, {"kind": "GATE", "id": "r3-rp-review"}]}
      ]
    },
    {
      "id": "AUTHORING-PROOF",
      "objective": "Give R2, Design and Plan proposals the same read-only material checks as Advance, preserve registration and Save behavior, and display the daemon's exact refusal inline without changing R3 decisions.",
      "dependsOn": ["R3-ACTIONS"],
      "scope": ["src/daemon/stage-settlement.ts", "ui/src/ActivityWorkspace.tsx"],
      "exclusions": [],
      "changeSurface": ["src/daemon/stage-settlement.ts", "ui/src/ActivityWorkspace.tsx"],
      "concernIds": ["daemon", "ui"],
      "authorityRefs": ["GW-P1-SOC", "GW-P1-DRY", "GW-DOC-TECHNICAL-ARCHITECTURE", "GW-DOC-CANONICAL-CONTRACTS", "GW-DOC-WORK-ITEM-DOCUMENT-SYSTEM", "GW-DOC-WORKBENCH-UX", "GW-FR-201-OBSERVATIONAL-READS"],
      "acceptanceRefs": ["GW-FR-096-LIFECYCLE-AUTHORITY-DISPOSITION", "GW-FR-226-WORKFLOW-CRITICAL-FEEDBACK"],
      "gateIds": ["typecheck", "build", "r2-intent-trace", "r3-registration"],
      "operationIds": [],
      "criterionProofs": [
        {"acceptanceRef": "GW-FR-096-LIFECYCLE-AUTHORITY-DISPOSITION", "targets": [{"kind": "GATE", "id": "r2-intent-trace"}, {"kind": "GATE", "id": "r3-registration"}]},
        {"acceptanceRef": "GW-FR-226-WORKFLOW-CRITICAL-FEEDBACK", "targets": [{"kind": "GATE", "id": "typecheck"}, {"kind": "GATE", "id": "build"}]}
      ]
    },
    {
      "id": "REVIEW-CURRENCY",
      "objective": "Separate current reviewed proposal identity from live conversation checks. Preserve OPEN consent, stale revision rejection and Return. Permit Advance after provider loss with proven current material and eliminate the unreachable bare R3 artifact assignment.",
      "dependsOn": ["AUTHORING-PROOF"],
      "scope": ["src/core/stage-admission.ts", "src/daemon/stage-settlement.ts", "ui/src/WorkItemWorkspace.tsx"],
      "exclusions": [],
      "changeSurface": ["src/core/stage-admission.ts", "src/daemon/stage-settlement.ts", "ui/src/WorkItemWorkspace.tsx"],
      "concernIds": ["core", "daemon", "ui"],
      "authorityRefs": ["GW-P1-CANONICAL-OWNERSHIP", "GW-DOC-TECHNICAL-ARCHITECTURE", "GW-DOC-CANONICAL-CONTRACTS", "GW-DOC-WORK-LIFECYCLE", "GW-DOC-WORKBENCH-UX", "GW-FR-221-READINESS-REVIEW-HIERARCHY"],
      "acceptanceRefs": ["GW-FR-001-GOVERNED-LIFECYCLE"],
      "gateIds": ["typecheck", "build", "r3-rp-readiness-ui", "r3-rp-review"],
      "operationIds": [],
      "criterionProofs": [
        {"acceptanceRef": "GW-FR-001-GOVERNED-LIFECYCLE", "targets": [{"kind": "GATE", "id": "r3-rp-readiness-ui"}, {"kind": "GATE", "id": "r3-rp-review"}]}
      ]
    },
    {
      "id": "PLAN-INSPECTION",
      "objective": "Inspect authoring Plans with REVIEW, show the valid zero-task state and preserve malformed-block errors and executable delivery checks.",
      "dependsOn": [],
      "scope": ["ui/src/DocumentWorkspace.tsx"],
      "exclusions": [],
      "changeSurface": ["ui/src/DocumentWorkspace.tsx"],
      "concernIds": ["ui"],
      "authorityRefs": ["GW-P1-SOC", "GW-DOC-TECHNICAL-ARCHITECTURE", "GW-DOC-CANONICAL-CONTRACTS", "GW-DOC-MARKDOWN-WORKBENCH", "GW-DOC-LIFECYCLE-CONTEXT", "GW-FR-098-READINESS-AUTHORITY-TOPOLOGY-REVIEW"],
      "acceptanceRefs": ["GW-FR-021-MARKDOWN-WORKSPACE"],
      "gateIds": ["typecheck", "build", "r3-document-review", "r3-delivery-boundary"],
      "operationIds": [],
      "criterionProofs": [
        {"acceptanceRef": "GW-FR-021-MARKDOWN-WORKSPACE", "targets": [{"kind": "GATE", "id": "r3-document-review"}, {"kind": "GATE", "id": "r3-delivery-boundary"}]}
      ]
    }
  ]
}
```
