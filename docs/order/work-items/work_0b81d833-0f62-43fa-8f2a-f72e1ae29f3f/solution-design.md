<!-- Order template: change-design-v2; authority: GW-DOC-LIFECYCLE-CONTEXT-V2, GW-DOC-TECHNICAL-ARCHITECTURE-V2, GW-DOC-TECHNICAL-ARCHITECTURE, GW-DOC-INSTALLATION-READINESS, GW-DOC-PUBLIC-REPOSITORY-DELIVERY, GW-DOC-EXTERNAL-FACTS -->
# Solution design — Compact production installation

## Requirement-to-solution map

For the [requested footprint](work-request.md), build one production application and keep the installation environment temporary. Target Order 0.6.0.

## Canonical owner/affected boundaries

Apply GW-DOC-TECHNICAL-ARCHITECTURE §§2, 7, 33.5 and 34.13. Keep deployment decisions in the installer and release preparation in the packager.

## Existing capability/reuse, behavior to replace, and necessary new concepts

Replace activation of the entire build directory with selection of runtime files. Reuse the existing authority catalog, Vite output, launcher and reversible installation transaction.

## Technical requirements/architecture

1. **Build.** Bundle the CLI entry point with its dependencies. Preserve the two-directory depth used by server assets, instruction resources and catalog lookup.
2. **Package.** Assemble the same application for a pinned checkout and release. Build installation and conversion entry points separately. Check archive identity and application contents in CI.
3. **Install.** Resolve tools from installation media. Keep the package-selected OpenCode binary after verifying it independently. Stage only the permanent payload and use the existing activation path.
4. **Verify.** Check the installed footprint, asset paths, catalog and dependency isolation. Exercise service startup and an established upgrade without changing workflow decisions.

## Contracts/state/data-flow changes

The installer recognizes the previous source layout for upgrade admission. The production launcher has one target. No database, provider event, workflow or user configuration schema changes.

## Decisions/rationale/rejected alternatives

Deduplicating equal binaries would leave unused platform variants and require shared file ownership. Copying only the selected executable avoids both problems.

## Compatibility/preservation

Keep offline conversion in the matching release. Preserve original authority bytes and version identity. Service restart can trigger normal linked Readiness recovery under GW-DOC-CANONICAL-CONTRACTS.

## Failure behavior

Reject incomplete applications before replacing the existing tree. Preserve rollback material until installation commits. Clean temporary build material on success and failure.

## Validation obligations

Measure allocated bytes once per inode. Verify a clean build and extracted archive, CLI version, private executables, static UI, instructions, authority resolution, and update continuity. Verify conversion and rollback independently when fixtures are available.
