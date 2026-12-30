<!-- Order template: defect-plan-v2; authority: GW-DOC-LIFECYCLE-CONTEXT-V2, GW-DOC-CANONICAL-CONTRACTS-V2, GW-DOC-SPECIFICATION-STANDARD-V2, GW-DOC-SYSTEMS-GOVERNANCE-PYRAMID-V1, GW-DOC-WORK-LIFECYCLE, GW-DOC-LIFECYCLE-CONTEXT, GW-DOC-TECHNICAL-ARCHITECTURE, GW-DOC-CANONICAL-CONTRACTS, GW-DOC-WORKBENCH-UX, GW-DOC-MINIMUM-CHANGE, GW-DOC-VALIDATION-STANDARD, GW-DOC-AGENT-OPERATING-RULES, GW-FR-096-LIFECYCLE-AUTHORITY-DISPOSITION, GW-FR-098-READINESS-AUTHORITY-TOPOLOGY-REVIEW -->
# Implementation plan for workflow integrity through Readiness

**Unsigned planning document** · [Work request](work-request.md) · Order 0.6.0 · `release/v0.6.0`

The highest-risk defect is a consent error. A reviewer can propose adding a project requirement binding. Choosing **Advance** can write that binding even though the human never chose **Accept findings**. Fix the selection of authorized effects first. Then align the evidence used to enable, execute and recover each decision.

All line references use `3c64ca3938911d5b88416376b353aec738c0f297`. The findings below come from production source inspection. The verification cases describe future observations.

## Root-cause remediation tasks/dependencies/objectives

Treat A–D as ordered changes to one workflow. They share decision and publication code. Integrate them together and check E against the result.

### A. Restrict publication to the human decision

**Defect.** `src/daemon/stage.ts:2206–2227` sends every accepted proposal through ordinary adoption. In `src/daemon/proposal-publication.ts:818–884` the presence of registration data controls staging, intent, publication and preparation of an R2 context. The proposal can be R3. When the declared source already matches, `src/daemon/registration.ts:138–150` can write the manifest. When it needs an unapplied R2 edit, publication can fail after writing the review.

**Change.** Use the existing proposal role and REVIEW/REPAIR operation in `src/core/stage-admission.ts:1321–1329` to select which registration, if any, the action authorizes. Consume that same selection for guarded paths, staging, intent construction, source inspection, manifest publication and dependency recording. Preserve the complete immutable proposal for review and hashing.

| Action | Files eligible for publication | Consequence |
|---|---|---|
| R2 Advance on a proposal | Reviewed R2 and its explicitly accepted registration | Resolve the resulting P3 inputs for Design |
| R3 Advance | Reviewed R3 only | Select AWAITING_SIGNOFF against the current upstream package |
| R3 Accept findings | Accepted changed owners and authorized registration | Record the set receipt, stay in R3 and start one independent review |

Apply the selection to continuation and interruption recovery too (`stage.ts:2174`, `proposal-publication.ts:942–1031`, `runtime.ts:262`). Keep intent checks strict. An inconsistent pending intent must stop before any additional write. Never reinterpret it as consent or rewrite history. Verify that sign-off reads the selected R3 and unchanged upstream identities.

### B. Validate cited findings with their original material

**Defect.** `src/core/stage-admission.ts:1593–1629` requires an exact base for each cited owner. Preview and consent provide those bases. Eligibility and Advance call the validator with an empty default map (`src/daemon/stage-settlement.ts:168–171,1041–1048`). Every nonempty deviation therefore fails even when the current delivery package is valid.

**Change.** Reuse the admitted R3 edit bases from `src/daemon/proposal-publication.ts:111–163` and the exact read, hash and decode checks in `stage-settlement.ts:627–705`. Resolve each citation against its original owner for both observation and submission. Reject drift, missing owners, invalid ranges and unchanged cited sections. Check delivery eligibility against the current PLAN. Proposed replacements supply evidence for the finding and cannot make an invalid current package executable.

### C. Separate assessment currency from conversational consent

**Defect.** `src/core/stage-admission.ts:1115–1144` uses `readinessAssessmentIsCurrent` for Advance. That function at lines 1758–1800 requires RUNNING, OPEN and a final message. `ui/src/WorkItemWorkspace.tsx:604,1952` also suppresses Advance using that result. The artifact branch in `stage-settlement.ts:915–930` cannot pass the core R3 target check.

**Change.** Reuse the current draft lineage, decision epoch, supersession, receipt and material checks for both actions. Keep settled conversational consent conditions on Accept findings. For Advance prove the exact current reviewed target under GW-DOC-CANONICAL-CONTRACTS §11.1 independently of provider availability. Preserve the §11.2 safeguards for pending questions, failed revisions and invalidated reviews. Never infer current assessment identity from a retained file, template or latest timestamp. For an artifact require existing evidence of a current review. Where that evidence is absent, refuse it and remove unreachable settlement handling. Keep explicit Return available under its existing rules.

### D. Align requirement identity and Advance validation

**D1. Existing bindings.** `src/core/governance.ts:371–383` proves a selected manifest mapping. Lines 510–536 verify exact declarations for additions and recheck the publishing R2's own bindings. An external registered declaration can disappear while its path still resolves. Discovery at lines 421–462 supplies candidates to the reviewer and cannot guarantee integrity.

Use the existing declaration parser in `src/core/work-item-source.ts:661–682` and registration eligibility logic for changed registration sources. Check applicable registered keys against the resulting selected bytes, including simultaneous R2 edits. Exercise both R2 acceptance and subsequent Design consumption through `src/daemon/authority.ts:315–354`. Preserve ordinary authority references with their own resolution rules. Do not impose a heading convention on every project reference, register all discovered rows or infer semantic applicability from a key match.

**D2. Eligibility.** `ui/src/ActivityWorkspace.tsx:231–253,320–330` treats artifact targets as eligible and queries proposal applicability for proposals. `stage-settlement.ts:154–195` adds R3 checks, while submission at lines 960–1049 also checks R2 authority, Design coverage and Plan task definitions. A successful preview can precede a deterministic refusal on unchanged inputs.

Factor the read-only material checks out of submission. Use them in the existing proposal observer and repeat them with fresh facts before committing. For artifacts use admitted material facts available to the workbench. Show any known blocker and distinguish an unchecked target from a verified one. Keep the daemon authoritative. Do not run publication, evidence retention or provider calls during observation. Preserve source, sequence, drainage and base rechecks at commit.

### E. Prove correction settlement and recovery

`src/daemon/authority.ts:1100–1195` reconstructs original and proposed contexts in dependency order. `src/daemon/proposal-publication.ts:718–770` checks evidence and contexts around publication. These paths do not call the entire preview validator again. That difference alone does not establish a defect.

Trace a settled and an interrupted set through `src/daemon/stage.ts:1142–1246`. Verify that consent binds the validated bytes and that recovery proves the same inputs and resulting dependencies. If a specific input escapes that proof, reuse its existing check at the missing boundary. Avoid replaying preview against partially published files or adding a second settlement validator.

## Requirement/design traceability

| Work | Canonical owner | Existing implementation to preserve |
|---|---|---|
| A, C | GW-DOC-WORK-LIFECYCLE §2, GW-DOC-CANONICAL-CONTRACTS §§11.1–11.2, GW-DOC-WORKBENCH-UX §14.6 | Human phase decisions in `src/core/lifecycle.ts:226–256` and separate repair consent in `src/daemon/stage-settlement.ts:708–812` |
| B, D | GW-FR-096-LIFECYCLE-AUTHORITY-DISPOSITION, GW-DOC-CANONICAL-CONTRACTS §§37.2, 37.4 | Coverage and REVIEW/DELIVERY distinction in `src/core/execution.ts:657–715` and `src/daemon/approval-authority.ts:665–698` |
| B, C, E | GW-FR-098-READINESS-AUTHORITY-TOPOLOGY-REVIEW, GW-DOC-LIFECYCLE-CONTEXT §7 | Scope evidence, complete revision selection, revalidation and independent reassessment |

## Module ownership/decomposition constraints and architecture-feedback checkpoints

Follow GW-P1-FCIS, GW-P1-SOC and GW-P1-DRY under GW-DOC-TECHNICAL-ARCHITECTURE §7. Core decides eligibility and authorized effects from canonical data. The daemon obtains exact bytes and manages transactions. Existing shell functions perform writes. The browser presents decisions. Review compiler-resolved dependencies when extracting shared logic and confirm that no policy is copied into the UI.

## Expected production and test/validation surface

Limit production changes to the named owners in A–D and their affected callers. Inspect `ui/src/ReadinessWorkspace.tsx:225–277,699–714,780–850` for consent and diff presentation. Preserve `src/daemon/artifact-commands.ts:61–90,127–245` and `src/daemon/stage-save.ts:184–215` unless a regression identifies a specific failure. No test edits are allocated.

## Incorrect behavior to delete/replace

Remove unconditional registration effects from ordinary R3 adoption, empty-base citation checks, duplicate live-conversation gates on Advance and separate implementations of material eligibility. Keep mutation-time rechecks. Retain the current semantic review of applicability, exclusions and task relevance in `src/daemon/stage-prompt.ts:255–268`. A prompt cannot enforce publication permissions.

## Completion evidence

For each case below record the selected decision, phase, affected file hashes and relevant event or receipt identities before and after. For a refusal verify absence of unintended writes and phase changes. Report checks actually performed and any unverified cases. Review the integrated diff against GW-DOC-MINIMUM-CHANGE and record release impact for 0.6.0 when implementing.

## Minimum-change forecast

One coordinated change across core, daemon and workbench. No new persistent state, manifest format, provider protocol, compatibility path, workflow controller or separate requirement registry. Preserve final approval and signed execution. Do not broaden this work into installer, post-approval execution or unrelated UI changes.

## Verification contract including reproduction/regression/preservation

Use the following bounded cases for future verification under GW-DOC-AGENT-OPERATING-RULES. Existing test names identify partial coverage only. No execution or test authoring is requested here.

| Case | Setup and action | Required observation |
|---|---|---|
| Intent and Save | Discuss an extra effect in Research, create a document, then save a revision against its expected hash | Work request remains unchanged. Save replaces the document identity, retires the superseded draft and leaves the phase selected. Stale writes fail. |
| Authority | Consume a registered key, retain an unrelated LOCAL row, then remove or duplicate the registered declaration while preserving its binding | Valid consumption succeeds without promoting LOCAL. Changed declaration fails qualification before Design consumes it. |
| Coverage | Omit an applicable key from Design, then put it only in the header of a nonempty Plan | Observation and submission identify the affected owner. Restoring the Design key and responsible task binding clears the defect. |
| Advance | Use a valid current delivery package with a cited conflict and a registration for an unchanged selected source. Advance, then inspect publication recovery | R3 alone publishes. Manifest and R1 through PLAN hashes stay identical. No repair receipt, reassessment or Approval. A changed citation base refuses before mutation. |
| Consent | From the same initial facts choose Accept findings. Include a registration against an edited R2 | Publish the complete accepted set with the resulting digest. Revalidate affected unchanged files without rewriting them. Record one receipt, invalidate the old review and start one fresh R3. |
| Dialogue | Explain, revise, ask a question and attempt stale acceptance. Separately lose provider availability after a settled review | Explanation preserves the revision. Replacement supersedes it. Pending or failed revisions cannot authorize corrections. Provider loss alone cannot invalidate proven reviewed material. |
| Recovery | Interrupt a set after one write, retry identical consent, then interrupt after settlement before reassessment | Resume only outstanding effects. No duplicate receipt or successor. Reject foreign bytes. Preserve inspection and recovery when review is incomplete. |
| Execution boundary | Review a procedure with zero tasks, then a mixed request delegating one deliverable | Document review can clear and remain interactive. Empty delivery admission fails. Only the requested deliverable receives tasks. Advance never starts execution. |

Existing anchors in `tests/` include `readiness-intent.test.ts` (`R2-INTENT-TRACE`), `readiness-registration.test.ts` (`R3-REGISTRATION`, `R3-REGISTRATION-RECOVERY`) and `readiness-scope.test.ts` (`R3-DOCUMENT-REVIEW`, `R3-DELIVERY-BOUNDARY`, `R3-MIXED-SCOPE`). Registration through repair does not prove the negative Advance case. The decisive manual check compares the two actions on equivalent starting material.

## Canonical order-tasks block

The requested deliverable is this plan. No implementation work is delegated by this document.

```order-tasks
{"version":1,"tasks":[]}
```
