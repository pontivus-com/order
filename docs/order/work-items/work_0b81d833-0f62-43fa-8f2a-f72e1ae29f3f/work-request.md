---
{
  "formatVersion": 1,
  "id": "work_0b81d833-0f62-43fa-8f2a-f72e1ae29f3f",
  "projectId": "order",
  "concernIds": ["foundation", "shell"],
  "schemaId": "change-v3"
}
---
# Compact production installation

<!-- Order template: change-intake-v2; authority: GW-DOC-WORK-ITEM-DOCUMENT-SYSTEM-V2, GW-DOC-WORK-LIFECYCLE-V1 -->

## Requested outcome

Reduce the installed application and private runtimes below 400 MiB on the measured Linux x64 configuration. Keep setup, upgrade, rollback and ordinary operation independent of host Node and host packages.

## Current context

At source revision `27401fa8` the installation occupied 2,121 MiB after accounting for hardlinks. The selected OpenCode executable and Bun together occupied about 364 MiB. See the [solution design](solution-design.md).

## Constraints/non-goals

Preserve user data, existing WorkItems and service ownership. Exclude persistent state, installation media and transient build space from the footprint measurement. Leave workspace retention unchanged.

## Evidence/references

GW-DOC-TECHNICAL-ARCHITECTURE, GW-DOC-INSTALLATION-READINESS and GW-DOC-PUBLIC-REPOSITORY-DELIVERY govern deployment and continuity.
