<h1 align="center">
  <img src="assets/order-logo-plate-dark-v2.svg" alt="Order" width="360">
</h1>

<p align="center">
  <strong>Ideas in. Results out.</strong>
</p>

<p align="center">
  From idea to verified result. Order carries software work through governed
  definition and, where implementation is required and authorized, execution,
  testing, review, bounded remediation, and independent verification.
</p>

<p align="center">
  <img src="https://img.shields.io/badge/software-factory-111A29?style=flat-square" alt="Software factory">
  <a href="https://github.com/pontivus-com/order/actions/workflows/ci.yml"><img src="https://github.com/pontivus-com/order/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <a href="https://github.com/pontivus-com/order/blob/master/LICENSE"><img src="https://img.shields.io/badge/license-Apache--2.0-blue?style=flat-square" alt="Apache-2.0"></a>
  <img src="https://img.shields.io/badge/Bun-1.4.4-blue?style=flat-square" alt="Bun 1.4.4">
  <img src="https://img.shields.io/badge/platform-Linux%20verified-lightgrey?style=flat-square" alt="Linux verified">
  <img src="https://img.shields.io/badge/release-v0.5.0-blue?style=flat-square" alt="Release v0.5.0">
  <a href="https://github.com/pontivus-com/order/stargazers"><img src="https://img.shields.io/github/stars/pontivus-com/order?style=flat-square" alt="GitHub stars"></a>
</p>

<p align="center">
  <a href="#quick-start"><strong>Quick start</strong></a> ·
  <a href="#how-it-works"><strong>How it works</strong></a> ·
  <a href="https://github.com/pontivus-com/order/tree/master/docs"><strong>Docs</strong></a>
</p>

## Turn ideas into verified results

Start with something that needs to happen: a feature, defect, change, investigation, audit, documentation update, infrastructure change, UI change, or other repository-governed work.

Order carries that work through the production process needed for the work itself. It establishes what is actually true, defines the required outcome, resolves the solution and implementation plan, and checks readiness. Where implementation is required and authorized, Order requires explicit sign-off, runs coding agents against the authorized work, tests and independently reviews the result, performs bounded remediation where appropriate, and produces a verified candidate. Work that validly requires no implementation terminates with its verified non-candidate result.

The user manages **what work should happen**. Order manages **how that work is carried through**.

Coding agents operate inside the factory. They do not get to silently redefine the assignment, broaden their own execution scope, or certify their own work as complete.

Some work correctly ends without implementation. An investigation can conclude that no change is required; an idea can be disproven, duplicate, or already satisfied. Order does not manufacture code merely because work entered the system.

## How it works

1. **Start with the work.** Create a WorkItem for the feature, defect, change, investigation, audit, or other governed repository work.
2. **Bring the idea into focus.** Order works through current-state research, requirements, design, planning, and independent readiness review as applicable.
3. **Authorize the exact package.** Productive implementation begins only after explicit sign-off on the resolved package, baseline, tasks, scope, and validation contract.
4. **Run the factory when implementation is required.** Coding agents execute only the authorized work. Order owns durable state, dependencies, verification, independent review, and bounded remediation.
5. **Get the result.** Every WorkItem ends at a governed **verified result**. Executed delivery work may terminate as a **verified candidate**; valid no-code work terminates with its verified non-candidate result.

The agent does the work. It does not redefine the work, and it does not certify its own result.

## See the factory

The lifecycle is intentionally more rigorous before implementation than during execution.

```text
IDEA
  |
  v
R1 RESEARCH
  |
  v
R2 REQUIREMENTS
  |
  v
DESIGN
  |
  v
PLAN
  |
  v
R3 READINESS REVIEW
  |
  v
AWAITING SIGN-OFF
  |
  | explicit authorization
  v
=============================
 EXECUTION AUTHORITY BOUNDARY
=============================
  |
  v
TODO
  |
  v
IMPLEMENT
  |
  v
MECHANICAL VERIFY
  |
  v
INDEPENDENT REVIEW
  |
  v
BOUNDED REMEDIATION
  |
  v
MECHANICAL VERIFY
  |
  v
VERIFIED CANDIDATE
```

Not every WorkItem traverses the entire implementation path. Investigations, audits, disproven work, duplicates, already-satisfied work, and blocked work can terminate earlier without manufacturing implementation.

See the [work lifecycle](docs/requirements/work-lifecycle.md) and [validation standard](docs/requirements/validation-standard.md) for the canonical transition and evidence rules.

## Know what the result means

A successful run is not “the agent produced a patch.”

A verified candidate means the exact authorized task was still valid against the current repository, implementation stayed inside its authorized boundary, prescribed deterministic verification passed, and independent semantic review accepted the result.

| Outcome | Meaning |
| --- | --- |
| **Verified candidate** | Authorized work was implemented and independently verified. |
| **Already satisfied / duplicate / disproven** | The work did not justify new implementation. |
| **Investigation / audit complete** | The requested analysis completed without manufacturing remediation work. |
| **Blocked / returned upstream** | A material requirement, design, authority, readiness, or validation issue must be resolved at its owning stage. |

Order stops at the verified result boundary. It does not automatically commit implementation or candidate changes, push, merge, deploy, or mutate production as part of v1. Order stores WorkItems and immutable lifecycle revisions in SQLite. Project Git retains code, project authority and the baseline for each approved package.

## Quick start

Order `0.5.0` is the current certified public release. Normal installation uses the immutable Order-owned release bundle and verifies its SHA-256 checksum before running the installer.

```bash
tmp="$(mktemp -d)" && cd "$tmp" && \
curl -fsSLO https://github.com/pontivus-com/order/releases/download/v0.5.0/pontivus-order.tar.gz && \
curl -fsSLO https://github.com/pontivus-com/order/releases/download/v0.5.0/pontivus-order.tar.gz.sha256 && \
sha256sum -c pontivus-order.tar.gz.sha256 && \
tar -xzf pontivus-order.tar.gz && \
./order/install.sh
```

The guided installer provisions the pinned runtime, Order's private OpenCode environment, target repository configuration, the local daemon, and the user-level service. It refuses success until `order status` is healthy.

Then:

```bash
order status
order open
```

`order open` runs on the VM and, by default, starts a temporary HTTPS UAT gateway on its private IPv4 interfaces (using the existing daemon port, normally 7347), then prints the remote browser URL and certificate SHA-256 fingerprint. Keep that terminal open while using the UI; press Ctrl+C to close remote access. The gateway requires OpenSSL for a short-lived self-signed certificate. Verify its printed fingerprint before accepting the browser trust warning. The VM IP and port must be reachable from your browser machine; firewall, hypervisor NAT and cloud port-forwarding rules remain host responsibilities. Order does not expose the daemon itself or require a CLI on the browser computer. Use `order open --no-tunnel` to turn off the temporary gateway and print only the original localhost URL.

To deliberately change the selected model or filesystem roots later:

```bash
order setup --reconfigure
```

`install.sh` starts the installer from a checkout or release. It installs the bundled application, private Bun and the selected OpenCode executable under `~/.local/share/pontivus-order` and exposes `~/.local/bin/order`. Set `PONTIVUS_ORDER_STATE_ROOT` to override the state root.

Useful operator commands include:

```bash
order daemon
order tick
order provider login <provider>
```

The guided installation manages the user-level `pontivus-order.service`; `order status` remains the supported health check.

Normal installation and update consume the certified Order-owned release bundle rather than arbitrary `master`. See the [public repository delivery and release standard](docs/governance/repository-delivery.md).

### Offline recovery in 0.6.0

Keep predecessor state roots separate. Order 0.6.0 opens only current SQLite state. The installer leaves Gateweft installations alone and accepts only current settings. Opening a repository never imports WorkItems.

Stop the Order service and any foreground daemon before either command. Choose new absolute paths outside the state root and project repositories. Keep the bundle private because it contains account state, evidence and historical Git objects.

```bash
order backup --destination "$HOME/order-backup"
order restore --bundle "$HOME/order-backup" --state-root "$HOME/order-restored"
```

Use a bundle only after backup reports `COMPLETE`. Restore verifies the bundle and creates an isolated state root. It leaves the service stopped and its configuration unchanged. After restore reports `COMPLETE`, explicitly select the restored root before starting Order against it.

### Migrate Git-native WorkItems offline

The 0.6.0 source checkout includes one migration tool. The installer, release bundle and installed CLI omit it. It accepts only the **SQLite v7 layout from `a6b14b31` plus its matching Project files** and produces a v8 backup. Other editions are refused unchanged. There is no staged upgrade from earlier versions.

Use the original installation account. Finish pending work in the original installation, stop its service and foreground writers cleanly, and leave its lock and drained custody record in place. Keep the original root, Git objects, working files and evidence available. Settings must already use OrderConfig v5 and, if present, saved instructions v3. The tool does not upgrade settings or transfer provider credentials.

From the 0.6.0 checkout with its pinned Bun and dependencies installed, substitute canonical absolute paths below. Repeat `--project-root` once per configured repository. Both output paths must be new, outside all state and Project roots, with existing private parent directories.

```bash
result="$HOME/order-migration"
target="$HOME/order-v8"
inputs=(--source-state-root "$HOME/order-v7" --project-root "$HOME/projects/example" --destination "$result")
bun scripts/migrate-work-items.ts preview "${inputs[@]}"
```

Preview uses a disposable snapshot. Check every WorkItem, selected revision and archived draft in the JSON report. Proceed only on exit zero with an empty `blockers` list. Enter the exact `digest` value, including `sha256:`, from that preview.

```bash
read -r -p 'Preview digest: ' digest
bun scripts/migrate-work-items.ts apply "${inputs[@]}" --digest "$digest"
```

Apply rechecks input identity and publishes the entire result or leaves the destination absent. Inspect `$result/report.json`. Keep the result directory private (mode `0700`). Its `original/` archive preserves predecessor material including the old database, Run history, signatures, evidence and Git history. Drafts and unselected snapshots remain historical. No Approval or permission to execute transfers. Restore the verified `backup/` separately with the 0.6.0 CLI.

```bash
bun src/cli.ts restore --bundle "$result/backup" --state-root "$target"
```

**Refusals.** One blocker stops the entire queue. Examples include an unsafe or occupied path, changed inputs, a pending conversion or publication, active Runs, unmatched database rows or files, duplicate or foreign identities, missing Git objects or evidence, and inconsistent history. Accepted outputs require exact bytes, decisions and dependencies. Missing R2 dispositions, ambiguous PLAN criterion bindings, prose-only R3 assessments and repair consent tied to old bytes cannot supply the required typed facts. Active execution, pending candidate acceptance and completed delivery cannot become current execution or verified completion. A terminal Investigation or Audit needs its original R1 acceptance.

Resolve pending effects through their original owner, recover missing originals from trusted backups and repeat preview. Never edit SQLite, rewrite consent or fabricate missing evidence. If the history cannot be represented, retain the original installation for inspection. Before activation, leave interrupted output inactive and retry with a fresh destination.

**Activation.** Wait for restore to report `COMPLETE`. Preserve each original Project manifest in the archive. If `pontivus-order.toml` still declares `[workItems]`, remove that retired section through the Project's normal Git process before starting 0.6.0. Expect changed authority to require revalidation. Select the restored root explicitly, check Project settings and sign in as needed. Never run both writers. After activation, stop Order and back up intervening work before using the [offline recovery procedure](#offline-recovery-in-060).

## Work from one place

The local browser workbench is the operating surface for the factory.

It provides one place to inspect and manage:

- proposed and active WorkItems;
- source and lifecycle documents;
- current stage and blockers;
- evidence and authority;
- readiness and sign-off;
- execution tasks and Runs;
- verification and review state;
- remediation;
- the final candidate patch and evidence.

The browser does not become a second source of workflow truth. Durable state remains daemon-owned, while project repositories retain authority for their own product intent, requirements, architecture, contracts, ADRs, tests, plans, and domain semantics.

See the [workbench UX](docs/requirements/workbench.md), [technical architecture](docs/architecture/technical-architecture.md), and [project governance integration](docs/requirements/project-governance-integration.md).

## Fits around your repositories and agents

Order is project-neutral. A target repository remains the engineering authority.

Order references and verifies that project's own governing artifacts rather than replacing them. Coding agents run inside the work Order has authorized; discoveries outside the active task become new ideas rather than silently expanding the current assignment.

Order currently uses OpenCode as the execution provider, but provider sessions do not own Order lifecycle state, approval state, or completion semantics.

The intended benefit is a software-production system that can carry recurring engineering work without requiring the user to manually shepherd every agent turn, retry, review, and verification step. Quantified productivity, time-saving, defect-reduction, or supervision-reduction claims are not yet established.

## Status and documentation

This checkout targets `0.6.0`. The certified release in [Quick start](#quick-start) predates the offline WorkItem migration tool.

The canonical design set begins at [docs/README.md](docs/README.md).

- [Product identity](docs/product/product-identity.md)
- [System brief](docs/product/system-brief.md)
- [Work lifecycle](docs/requirements/work-lifecycle.md)
- [Validation standard](docs/requirements/validation-standard.md)
- [Minimum-change standard](docs/governance/minimum-change.md)
- [Project governance integration](docs/requirements/project-governance-integration.md)
- [Technical architecture](docs/architecture/technical-architecture.md)
- [Canonical contracts](docs/contracts/canonical-contracts.md)
- [WorkItem document system](docs/requirements/work-item-documents.md)
- [Workbench UX](docs/requirements/workbench.md)
- [Public repository delivery and release](docs/governance/repository-delivery.md)
- [Changelog](CHANGELOG.md)

## Repository development

Repository work follows `GW-DOC-AGENT-OPERATING-RULES` ([agent instructions](AGENTS.md)), `GW-DOC-VALIDATION-STANDARD` and `GW-DOC-MINIMUM-CHANGE`.

`pontivus-order.toml` supplies the commands for delivery gates owned by `GW-DOC-PUBLIC-REPOSITORY-DELIVERY`. `bun run check` runs formatting and lint checks.

## Contributing

See [contributing](CONTRIBUTING.md). All public repository changes are delivered through pull requests to `master`, with the required changelog and release-impact metadata.

Preserve the central contract: the work must be resolved before productive execution, implementation must stay inside the authorized task, and completion must be established by independent verification rather than builder self-attestation.

## License

Order is licensed under **Apache License 2.0** (`Apache-2.0`). See [LICENSE](LICENSE).
