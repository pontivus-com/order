<!-- Order template: change-r1-v2; authority: GW-DOC-WORK-LIFECYCLE-V1, GW-DOC-LIFECYCLE-CONTEXT-V2, GW-DOC-WORK-LIFECYCLE, GW-DOC-TECHNICAL-ARCHITECTURE, GW-DOC-CANONICAL-CONTRACTS -->

## Current state/absence

At Order `0c32e806`, presentation depends on the sender and the review heading. The repair path addresses a single document.

## Evidence

- `ui/src/ActivityWorkspace.tsx:701,728–750` places the draft in a preformatted block, emits operator text directly and uses Markdown for reviewer messages.
- `ui/src/ReadinessWorkspace.tsx:75–108` selects specific headings. AWB `work_f815f6b2-ae39-4e85-b5c8-3bf5c4545001/readiness-review.md` contains six descriptions at lines 7–12 under Readiness verdict. Adversarial findings begins with concurrency evidence at line 71. Selecting the latter misses all six descriptions.
- `src/core/work-item-source.ts:432–453,844–862` pins the delivery review template and checks ordered heading lines. `src/daemon/stage-settlement.ts:559–622` admits repair against a specific proposal and receipt.

## Governing authority

GW-DOC-WORK-LIFECYCLE governs progression. GW-DOC-CANONICAL-CONTRACTS owns proposal publication. GW-DOC-TECHNICAL-ARCHITECTURE §7 governs existing material.

## Affected producer→consumer path

The reviewer produces the assessment. Stage admission records it, Review presents it, and the daemon publishes what the operator accepts. Historical reviews reach the new reader through standalone conversion.

At `a36c2622` the 16 repository Work requests use seven change-v2, six defect-v2, two change-v1 and one audit-v1 pins. All require conversion at cutover, including this request. This count excludes other configured projects. The current checker includes tests in `tsconfig.json`. Existing R3-RP-CONSENT and R3-RP-READINESS-UI assertions require the old rationale input and cannot certify the replacement.

## Downstream invariants

Preserve evidence, conversation, approval identity and explicit human advancement. One document can address multiple findings. One finding can require several documents.

## Unresolved facts

The six-description example establishes the observed omission. It does not establish that every existing review can be converted unambiguously.

## Verdict

The [request](work-request.md) is supported by the observed rendering and publication paths. The [requirements](requirements.md) cover both.
