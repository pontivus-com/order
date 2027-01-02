import { afterEach, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { resolveProjectAuthority } from "../src/core/governance.ts";
import { parseSignedPlan, requireRequirementCoverage } from "../src/core/execution.ts";
import { p3Material, requireCurrentR2Material } from "../src/daemon/authority.ts";
import { loadValidatedProjectManifest, resolveAuthoritySources } from "../src/shell/project.ts";

const roots: string[] = [];
afterEach(() => { for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true }); });
const marker = "<!-- order-requirement:FR-01 -->";
const provision = `### Display title\n${marker}\n\nPublish the report.\n`;
const project = async (content = provision + "# Alternative\n<!-- order-requirement:GW-FR-01 -->\nSave the report.\n", other = "") => {
  const root = mkdtempSync(join(tmpdir(), "order-r2-p3-")); roots.push(root); mkdirSync(join(root, "docs"));
  writeFileSync(join(root, "docs/p3.md"), content);
  writeFileSync(join(root, "docs/other.md"), other);
  writeFileSync(join(root, "docs/p2.md"), "# P2\nContext only.\n");
  writeFileSync(join(root, "pontivus-order.toml"), 'version = 1\nprojectId = "fixture"\n[authority]\np1 = []\np2 = ["docs/p2.md"]\np3 = ["docs/p3.md","docs/other.md"]\np4 = []\np5 = []\np6 = []\n[refs]\nFR-01 = "docs/p3.md"\nGW-FR-01 = "docs/p3.md"\nGW-P2-01 = "docs/p2.md"\n');
  const manifest = await loadValidatedProjectManifest(root);
  const sources = await resolveAuthoritySources(root, manifest);
  return resolveProjectAuthority(manifest, sources, [], new Map([
    ["docs/p3.md", p3Material(new TextEncoder().encode(content))],
    ["docs/other.md", p3Material(new TextEncoder().encode(other))],
  ]));
};
const r2 = (authorityRef: string, kind = "REFERENCE") => JSON.stringify({
  formatVersion: 2, authorityRefs: [], body: {
    requirements: [{id:"RQ-01", statement:"Publish the report.", disposition:{kind, authorityRef}}],
  },
});

test("R2-P3-STRUCTURE accepts selected P3 refs in current delivery schemas", async () => {
  const authority = await project();
  for (const schema of ["change-v3", "defect-v3"] as const) {
    expect(requireCurrentR2Material(schema, r2("FR-01"), authority)).toEqual(["FR-01"]);
    expect(requireCurrentR2Material(schema, r2("FR-01", "DELTA"), authority)).toEqual(["FR-01"]);
  }
  expect(requireCurrentR2Material("change-v3", r2("GW-FR-01"), authority)).toEqual(["GW-FR-01"]);
});

test("R2-P3-STRUCTURE refuses misleading, duplicate and foreign P3 declarations", async () => {
  const invalid = [
    "# FR-01\nPublish the report.\n",
    "```md\n" + provision + "```\n",
    provision.replaceAll(/^/gm, "> "),
    provision.replaceAll(/^/gm, "    "),
    "<div>\n" + provision + "</div>\n",
    provision.replace(marker, marker + " "),
    provision.replace(marker, "\n" + marker),
    provision.replace("Publish the report.", "## New section"),
    provision + provision,
  ];
  for (const content of invalid) {
    const attempt = async () => requireCurrentR2Material("change-v3", r2("FR-01"), await project(content));
    await expect(attempt()).rejects.toThrow();
  }
  for (const content of ["", provision]) {
    const authority = await project(content, provision);
    expect(() => requireCurrentR2Material("change-v3", r2("FR-01"), authority)).toThrow();
  }
});

test("R2-P3-STRUCTURE refuses malformed dispositions and non-P3 owners", async () => {
  const authority = await project(), valid = r2("FR-01");
  const bad = [
    valid.replace('"id":"RQ-01",', ""),
    valid.replace('"id":"RQ-01"', '"id":"RQ-01","id":"RQ-02"'),
    r2("FR-01", "LOCAL"), r2("FR-01", "OTHER"), r2("FR-01 docs/p3.md"),
    r2("WF-FR-01"), r2("MISSING"), r2("GW-P2-01"),
  ];
  for (const material of bad) {
    let failure: unknown = null;
    try { requireCurrentR2Material("change-v3", material, authority); } catch (error) { failure = error; }
    expect(failure).toMatchObject({ orderCode: "STAGE_AUTHORITY_PRECONDITION" });
  }
});

test("R2-P3-STRUCTURE binds exact R2 IDs to the linked task and its acceptance criterion", () => {
  const task = { id: "publish", objective: "Publish", dependsOn: [], scope: ["report.txt"], exclusions: [],
    acceptanceRefs: ["AC-01"], authorityRefs: ["FR-01"], changeSurface: ["report.txt"], gateIds: ["report"], concernIds: [] };
  const coverage = [{requirementId: "RQ-01", kind: "DELEGATED", bindings: [{taskId: "publish", acceptanceRef: "AC-01"}]}];
  const raw = JSON.stringify({formatVersion: 2, authorityRefs: [], body: {taskBlock: {version: 1, tasks: [task]}, coverage}});
  const design = JSON.stringify({formatVersion:2, authorityRefs:["FR-01"], body:{narrative:"Publish report"}});
  const admit = (plan: string) => requireRequirementCoverage("change-v3", r2("FR-01"), design, parseSignedPlan(new TextEncoder().encode(plan)));
  expect(() => admit(raw)).not.toThrow();
  expect(() => admit(raw.replace("RQ-01", "RQ-02"))).toThrow();
  expect(() => admit(raw.replace("FR-01", "FR-02"))).toThrow();
  expect(() => admit(raw.replace('"taskId":"publish"', '"taskId":"save"'))).toThrow();
  expect(() => admit(raw.replace('"acceptanceRef":"AC-01"', '"acceptanceRef":"FR-01"'))).toThrow();
});
