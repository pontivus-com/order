# System brief

**Status:** Adopted target product boundary; productive cutover remains separately gated
**Canonical concern ID:** `GW-DOC-SYSTEM-BRIEF`  
**Versioned concern ID:** `GW-DOC-SYSTEM-BRIEF-V2`  

## 1. Problem

Repeated coding-agent execution is easy to automate and easy to misuse.

A timer that periodically sends an agent a prompt creates an implicit production pressure: every invocation is encouraged to produce something. Ambiguous work, stale assumptions, adjacent observations, and self-certified completion then become code churn.

Order solves the control problem around agentic software work.

It must ensure that:

- ambiguous ideas cannot silently become executable work;
- current-state claims are verified before implementation;
- requirements, design, implementation planning, and readiness are distinct stages;
- implementation authority exists only after explicit sign-off;
- implementation agents cannot broaden their own scope;
- verification is external to the implementation agent;
- retries are bounded;
- execution state is durable outside model sessions;
- doing nothing is a correct outcome when no authorized work exists.

## 2. Product identity

Current public naming, endorsed identity, category, proposition, family wording and approved product-language hierarchy are owned by `GW-DOC-PRODUCT-IDENTITY-V2`.

The former name **Gateweft** is retained only as migration/provenance terminology. Stable `GW-*` machine identifiers are intentionally unchanged and are not current public product naming.

## 3. Product boundary

Order owns:

- a local interactive workbench for investigation, requirements, design, planning, authority/evidence inspection, sign-off and candidate review;
- installation-local WorkItem identity, originating intent and immutable lifecycle JSON revisions selected under explicit human lifecycle decisions;
- work-item lifecycle state;
- references to authoritative project artifacts;
- explicit approval records;
- executable task contracts derived from approved work;
- task eligibility, dependencies, and run state;
- coding-agent invocation;
- deterministic verification orchestration;
- independent review invocation;
- bounded remediation policy;
- run evidence and terminal result classification.

Order does **not** own:

- product strategy;
- project architecture;
- repository domain semantics;
- ADR authority;
- workflow contracts;
- source-code architecture rules;
- project-specific test semantics;
- deployment policy;
- merge authority;
- production mutation authority.

Those remain owned by the project being changed.

## 4. Relationship to project repositories

A project repository retains authority over project governance, code, manifest, protected candidate/evidence Git objects and the signed execution baseline. For the SQLite lifecycle target, **the repository is not the owner or a recovery source of WorkItem identity, originating intent or saved lifecycle revisions**. A clone alone cannot reconstruct the queue or Approval history. Order owns these installation-locally; recovery requires a verified, operator-controlled backup of the relevant SQLite state and external evidence. This changes no project authority or release/merge permission.

Order references project artifacts rather than replacing them. A work item may reference, for example:

- investigations;
- requirements documents;
- ADRs;
- design reports;
- implementation plans;
- agentic contracts;
- test contracts;
- repository instructions such as `AGENTS.md`.

Order records stable references and content hashes so approval applies to an exact package.

Order is project-neutral. Its domain model must contain no consumer-project-specific concepts.

## 5. Relationship to Span

The canonical Pontivus-family relationship and approved public wording are owned by `GW-DOC-PRODUCT-IDENTITY-V2`.

At the product-boundary level, Span may be consumed as semantic context or agent tooling, but Span owns none of Order's lifecycle, approval, execution or verification state, and Order must remain usable without project-specific semantic tooling.

The integration boundary is therefore:

```text
project authority + semantic context
              |
              v
          Order
   lifecycle / authorization
          /       \
         /         \ when execution is authorized
        v           v
verified no-code   coding agent
    result             |
                       v
              verified candidate
```

## 6. Desired lifecycle

Order carries untrusted software-work intent through human-led conversational definition and exact stage acceptance before implementation authority can exist. Valid investigation may establish a terminal no-code outcome. Where implementation is needed, human sign-off of the exact ready package is the last routine authorization; Order autonomously implements, independently verifies and performs bounded correction through verified completion or genuine hold/return. Completed work remains inspectable; later defects follow governed intake. Completion does not authorize downstream delivery.

The exact WorkItem stages, transitions and pre-sign-off decision boundaries are owned by `GW-DOC-WORK-LIFECYCLE`. The exact post-sign-off implementation, mechanical-verification, independent-review and bounded-remediation semantics are owned by `GW-DOC-VALIDATION-STANDARD-V1` and the downstream execution architecture.

**One-time activation boundary.** Existing installed Git-native WorkItems and their Approval/signing remain the sole productive lifecycle authority before a separately verified exclusive cutover. The adopted SQLite target is prospective until the successor runtime is independently proved, the prior writer is stopped, required pending effects are settled and the operator selects the new installation-local state root. The operator may start fresh or explicitly restore a verified queue prepared by the separate offline WorkItem migration tool under `GW-DOC-INSTALLATION-READINESS` §6. Historical records and Approvals remain intact and read-only outside the productive runtime. No dual productive authority, clone import, automatic migration or inferred consent is allowed. The existing installed runtime may sign and execute the separate delivery WorkItem against its exact committed Git-native PLAN and authority baseline. The successor cannot authorize its own implementation. Productive adoption requires compatible P3–P6 and the existing human readiness/sign-off process.

This P2 owner fixes the desired product outcome and authorization boundary, not another lifecycle state machine.

## 7. Non-goals for v1

Order v1 will not provide:

- a remotely hosted or multi-user web service;
- a Kanban product;
- a general workflow DSL;
- a generalized multi-agent framework;
- autonomous task invention;
- autonomous architecture decisions;
- agent-generated priority changes;
- automatic commits, pull requests, merges, or deployments;
- multi-repository parallel execution;
- distributed workers;
- Redis, Kafka, Celery, or Temporal;
- dynamic model routing;
- a plugin ecosystem;
- compatibility with every coding CLI.

The v1 user interface is a local browser application served by the Order daemon. It is a control surface over canonical Order/project state, not another source of authority.

The initial execution provider is OpenCode.

## 8. Success criterion

A successful Order WorkItem reaches a verified terminal result that is valid for its governed work kind and current authority.

A successful result does **not** require implementation. Investigation/Audit completion and other schema-valid no-code outcomes may terminate successfully when the governed lifecycle establishes that no candidate is required.

When implementation is required and explicitly authorized, candidate success is stricter than "the agent produced a patch." It means:

> An exact, approved execution task was still valid against the current repository, was implemented without exceeding its authorized boundary, and passed both prescribed deterministic verification and independent semantic review.

Anything less remains incomplete, returned to its owning stage, or blocked.

## 9. Stable product-intent reference

**GW-P2-CONTROLLED-WORK** — Order exists so repeated coding-agent work progresses to implementation only when the work is factually grounded, explicitly specified, architecture-consistent, independently judged ready, explicitly authorized, and independently verified afterward.

This is the stable P2 reference for the v1 functional requirements in [GW-DOC-WORK-LIFECYCLE §7](../requirements/work-lifecycle.md). It does not add behavior beyond §§1–7; it gives that already-approved product intent a machine-resolvable identity.
