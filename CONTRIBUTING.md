# Contributing to Order

Order is a public repository. All changes are delivered through pull requests to `master`; direct delivery to `master` is not an accepted contribution path.

The canonical contribution, versioning, changelog, tagging and release rules are defined by:

- [Public repository delivery and release standard](docs/governance/repository-delivery.md)
- [Repository operating rules](AGENTS.md)

Before opening a PR:

1. branch from current `master`;
2. keep the change cohesive;
3. update `CHANGELOG.md` under `[Unreleased]`;
4. declare the SemVer release impact and intended release train in the PR;
5. follow `GW-DOC-AGENT-OPERATING-RULES` for minimal changes and targeted testing; run existing fast checks and report one manual or existing smoke check.

`pontivus-order.toml` defines delivery gates. Missing or deleted tests do not authorize recreating suites or harnesses.
