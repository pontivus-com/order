# Contributing to Order

Order is a public repository. All changes are delivered through pull requests to `master`; direct delivery to `master` is not an accepted contribution path.

The canonical contribution, versioning, changelog, tagging and release rules are defined by:

- [GW-DOC-PUBLIC-REPOSITORY-DELIVERY](docs/governance/repository-delivery.md)
- [GW-DOC-AGENT-OPERATING-RULES](AGENTS.md)

Before opening a PR:

1. branch from current `master`;
2. keep the change cohesive;
3. update `CHANGELOG.md` under `[Unreleased]`;
4. declare the SemVer release impact and intended release train in the PR;
5. apply `GW-DOC-MINIMUM-CHANGE`, `GW-DOC-VALIDATION-STANDARD` and `GW-DOC-AGENT-OPERATING-RULES` to the contribution.

`pontivus-order.toml` supplies the delivery-gate commands.
