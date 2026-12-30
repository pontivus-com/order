<!-- Order template: investigation-r1-v2; authority: GW-DOC-WORK-LIFECYCLE-V1, GW-DOC-LIFECYCLE-CONTEXT-V2, GW-P1-DOD, GW-P1-FCIS, GW-P1-CANONICAL-OWNERSHIP, GW-DOC-TECHNICAL-ARCHITECTURE, GW-DOC-CANONICAL-CONTRACTS, GW-DOC-WORK-ITEM-DOCUMENT-SYSTEM, GW-DOC-WORKBENCH-UX, GW-DOC-OPENCODE-INTEGRATION-V1 -->

## Question

How can an author change the wording or layout of a review without accidentally changing the decision the software takes? This investigation answers the [work request](work-request.md). The recommendations below are proposals for evaluation. They confer no approval or new runtime contract.

## Evidence for/against

### Two failures on one unchanged Requirements proposal

The reported run recorded a final message, proposal and proposed acceptance at sequences 29–31. At inspection the run still ended at 31. The recommendation was advisory. No human acceptance was recorded in that sequence.

1. **Generation.** The proposal had no registration or registration request. At the pinned baseline, `src/daemon/stage.ts:239–291` checks applicability and scope. In `src/daemon/proposal-publication.ts:249–258` the R2 material check sits inside the registration branch. A draft with no registration can therefore reach the recommendation without that check. The existing material correction path at `stage.ts:722–759` is specific to R3.
2. **Refusal.** Advance eligibility calls the authoring validation in `src/daemon/stage-settlement.ts:210–222,240–263`. The first nonblank line under the ledger heading was an explanatory sentence at line 34. The table started at line 36. The parser at `src/core/work-item-source.ts:620–657` treated the sentence as the header. A second fault was hidden by that failure. All 20 owner cells contained a key plus a path. None matched the manifest verbatim. All 20 bare keys existed. Exact resolution in `src/core/governance.ts:371–381` remains necessary. Stripping arbitrary suffixes could silently bind the wrong owner.
3. **Flashing.** `ui/src/useWorkItemObservation.ts:18–48` polls every second. A failed first observation has no successful data to retain. On refetch the query clears its error while pending. `ui/src/ActivityWorkspace.tsx:507–513` removes the warning until the same refusal arrives. Retaining previous successful data and discarding obsolete sequence conflicts address different cases. No new event is needed for this cycle.

The incident evidence comes from a read-only inspection of the local event record and manifest. The rendering sequence is a source-level diagnosis. No browser trace or independently reproduced execution is claimed.

### Other places where the same distinction matters

Paths below are relative to `src/`. These are design exposures identified by inspection. Only the preceding incident was observed.

| Decision or dependency | Current evidence | Candidate change |
|---|---|---|
| Intake and requested outcome | `core/work-item-source.ts:396–402,762–842` checks literal heading lines but extracts meaning through parsed sections. A heading in a code sample can be counted differently. | Give the outcome its own field. Keep examples in narrative. |
| Stage identity and coverage | `core/work-item-source.ts:534–595,694–733` reads an HTML comment and ordered titles. `core/execution.ts:657–688` consumes those refs. | Carry schema identity, references and section identities explicitly. Render titles in the reader. |
| R2 declarations and registration | `core/work-item-source.ts:605–680` splits pipes, takes the first word of a requirement and also discovers keys from headings. | Supply stable declaration keys and typed dispositions. Resolve keys against selected, pinned sources. Keep registration an explicit effect. |
| Plan and approval | `core/execution.ts:627–654` locates fenced JSON by regular expression. The task data itself already has a schema. | Reuse the task schema directly. An example fence in prose must never delegate execution. Preserve review and delivery distinctions. |
| Review verdict | `core/markdown-blocks.ts:32–37` and `daemon/proposal-publication.ts:259–266` compare CLEAR with an English sentence. | Derive display copy from the assessment. Validate consistency of the result, findings and proposed edits before rendering. |
| Correction coverage | `core/stage-admission.ts:1562–1593` pairs sections by unique title. Missing or ambiguous titles skip a comparison. | Bind citations to the exact base revision, field identity and range. Account explicitly for deletion or replacement. A renamed heading cannot prove a correction. |
| Governance selection | `core/authority-selection.ts:327–359` locates headings and paragraph prefixes. | Resolve stable provision IDs within a pinned authority edition. Verify unique membership and exact source spans when publishing the edition. Reject unknown or ambiguous selections. |
| Feedback recovery | `daemon/stage-feedback.ts:154–210,320–335` recovers event lists from English labels in a captured request. | Capture the ordered event identities and request digest together when selecting context. Retain original request bytes for audit. Verify membership, lineage and the binding on recovery. |
| Provider exchange | `shell/opencode-turn.ts:621–659` decodes framed bodies and typed headers. | Framing is an explicit protocol. Keep decoding at the boundary. Assess a transport change only if exact body preservation, rejection of ambiguity and recovery can all be demonstrated. |

## Findings

### Recommended architecture

Apply `GW-P1-DOD` at the first boundary where Order knows a fact. For a future document version, prefer **one repository-owned record per stage**, containing the stage's existing canonical data and editable narrative fields. For example, an R2 entry would carry its local identity, disposition, applicable authority key and narrative separately. The workbench could show the resolved path alongside the key without ever asking an author to type the path into the key. A reviewer still judges whether that authority applies.

| Option | Assessment against portability, deterministic decisions and edit safety |
|---|---|
| More examples, stricter prompts or a more tolerant table reader | Useful for author assistance or conversion. None can unambiguously recover missing intent or remove the second representation of a verdict. |
| Structured metadata embedded in editable Markdown | Preserves direct editing. Suitable for a bounded transition if one parser owns the envelope and only explicit fields carry machine meaning. Delimiter handling, duplicate edits and nested examples remain risks. |
| Separate editable Markdown and structured copies of the same facts | Reject. Conflicting edits and partial publication require a reconciliation policy and create competing owners. |
| Database as sole document store | Reject for portable project material under `GW-DOC-WORK-ITEM-DOCUMENT-SYSTEM`. Runtime receipts and session history still belong to their current owners. |
| One versioned record containing typed fields and narrative | Preferred for investigation. One revision can bind all reviewed content. Costs include less convenient raw editing, a new editor path and explicit conversion of existing projects. Generate Markdown on demand for reading or export. |

The preferred option would change `GW-DOC-TECHNICAL-ARCHITECTURE` §§11, 30 and `GW-DOC-CANONICAL-CONTRACTS` §§7, 31–32. Current governed paths and formats remain in force pending that decision. No additional repository service, DTO family, parallel task model or browser policy engine is needed.

### Walkthrough of an R2 correction

1. **Shell.** Decode the declared version once. Reject duplicate fields, unknown variants and malformed values before any effects. Supply exact input bytes, selected authority and the current base identities to the existing decision owner.
2. **Functional core.** Validate the prospective R2 material for every proposal. Apply registration-specific checks only when registration was requested. If proposed additions exist, resolve against the prospective manifest without publishing it. Return actionable issues at the offending fields. For the observed case, identify each invalid owner and show eligible keys separately. Never guess a replacement.
3. **Daemon.** Retain failed attempts as evidence. Withhold an acceptance recommendation until the same material checks used for Advance succeed. Allow bounded correction only when the applicable stage contract permits it. Otherwise preserve the draft and explain the refusal. Missing intent or authority goes back to the human. A successful check grants no consent.
4. **Workbench.** Present the last settled refusal for the same proposal, decision owner and input revision while refreshing. Distinguish validation refusal from connectivity failure. Supersession clears obsolete feedback. Pending, failed or obsolete checks cannot enable an action. The daemon remains responsible for eligibility.
5. **Commit and recovery.** On human submission recheck exact revision, sequence, authority, targets and applicable guards. If any input drifted, refuse before writing. Bind intent and receipt to the selected effect set. Resume only that intent after interruption. R3 Advance and Accept findings continue to authorize different effects.

### Migration and evidence

First isolate the two incident fixes within the current contracts. Review every recommendation path for the same gap between preview and submission. Check all consumers of the shared eligibility observation, including proposal review and Readiness. These changes can be evaluated independently of a repository format change.

Before changing storage, trace one R2 record through Design coverage, Plan bindings, R3 correction, final approval and recovery. Compare the proposed record with embedded metadata using the same real document. Include external editing, reviewable Git differences, merge conflicts, discovery from a fresh clone and interruption during publication.

Use the offline conversion boundary of `GW-DOC-CANONICAL-CONTRACTS` §32 if a new format is adopted. Inventory inputs and report ambiguity before writing. Preserve original signed bytes, evidence, digests and chronology. Conversion cannot transfer approval to new bytes. Require explicit disposition for unresolved keys or contradictory verdicts. Prove restart and rollback against the original snapshot before cutover.

| Evidence to obtain | Expected observation |
|---|---|
| Reword a display label, translate the CLEAR sentence, reorder displayed columns or include a sample task fence in narrative | Identical decision for identical canonical inputs. No extra task or registration. |
| Change a reviewed narrative byte, authority edition, owner key or base revision | Recheck freshness and invalidate affected proofs under their existing owners. Display independence never exempts reviewed content from custody. |
| Submit the incident proposal with and without registration | Detect malformed material before recommending acceptance. No manifest write or phase change. |
| Repeat refusal, pending refresh, same refusal, network failure, successful recheck and supersession | Stable relevant explanation, distinct connection status and no stale enablement. |
| Interrupt after an authorized write and replay recovery twice | Exactly the consented effects and one settlement. Refuse foreign bytes. |

## Unresolved questions

- Does direct editing of standalone Markdown remain a product requirement for every stage? If so, evaluate a single structured envelope with editable narrative before choosing a new file format.
- Which repository edits represent changes to reviewed content, and which outputs may be regenerated solely for display? Resolve this per artifact before specifying hashes or conversion.
- Which upstream stages may attempt automatic correction, with what limit and evidence? The R3 path supplies no general permission.

## Conclusion

Address the recommendation and polling defects first. Evaluate the R2 record through the entire approval path before selecting a storage format. The highest-value change is to carry a known fact from its owner to each consumer without reconstructing it from a document or a screen.
