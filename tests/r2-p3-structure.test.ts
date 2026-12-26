import { afterEach, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { resolveProjectAuthority } from "../src/core/governance.ts";
import { stageTemplateForSchema, validateStageDocumentStructure } from "../src/core/work-item-source.ts";
import { requireCurrentR2Material } from "../src/daemon/authority.ts";
import { loadValidatedProjectManifest, resolveAuthoritySources } from "../src/shell/project.ts";

const roots: string[] = [];
afterEach(() => { for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true }); });
const project = async () => {
  const root = mkdtempSync(join(tmpdir(), "order-r2-p3-")); roots.push(root); mkdirSync(join(root, "docs"));
  writeFileSync(join(root, "docs/p3.md"), "# P3\nReviewed functional authority.\n");
  writeFileSync(join(root, "docs/p2.md"), "# P2\nContext only.\n");
  writeFileSync(join(root, "pontivus-order.toml"), 'version = 1\nprojectId = "fixture"\n[authority]\np1 = []\np2 = ["docs/p2.md"]\np3 = ["docs/p3.md"]\np4 = []\np5 = []\np6 = []\n[refs]\nFR-01 = "docs/p3.md"\nGW-FR-01 = "docs/p3.md"\nGW-P2-01 = "docs/p2.md"\n');
  const manifest = await loadValidatedProjectManifest(root);
  return resolveProjectAuthority(manifest, await resolveAuthoritySources(root, manifest));
};
const r2 = (owner: string, schema: "change-v2" | "defect-v2" = "change-v2") =>
  stageTemplateForSchema(schema, "R2")!.replace("|  |  |  |", `| Reviewed outcome | REFERENCE | ${owner} |`);

test("R2-P3-STRUCTURE accepts only selected P3 refs without repinning historical v2", async () => {
  const authority = await project();
  for (const schema of ["change-v2", "defect-v2"] as const) {
    const material = r2("FR-01", schema);
    expect(requireCurrentR2Material(schema, material, authority)).toEqual(["FR-01"]);
    expect(() => validateStageDocumentStructure(schema, "R2", material)).toThrow(/GW-\*/);
  }
  expect(requireCurrentR2Material("change-v2", r2("GW-FR-01"), authority)).toEqual(["GW-FR-01"]);
});

test("R2-P3-STRUCTURE refuses malformed tables and non-P3 owners", async () => {
  const authority = await project(), valid = r2("FR-01"), row = "| Reviewed outcome | REFERENCE | FR-01 |";
  const bad = [
    stageTemplateForSchema("change-v2", "R2")!,
    valid.replace("| Requirement | Disposition | Canonical owner |", "| Other | Disposition | Canonical owner |"),
    valid.replace("|---|---|---|", "|--|--|--|"),
    valid.replace(row, "Reviewed outcome | REFERENCE | FR-01 |"),
    valid.replace(row, "| Reviewed outcome | REFERENCE | FR-01 | EXTRA |"),
    valid.replace(row, "| Reviewed outcome | REFERENCE |"),
    valid.replace(row, row + "\n| Invalid | OTHER | FR-01 |"),
    valid.replace(row, "| Reviewed outcome |  | FR-01 |"),
    valid.replace(row, "| Reviewed outcome | REFERENCE |  |"),
    r2("WF-FR-01"), r2("MISSING"), r2("GW-P2-01"),
  ];
  for (const material of bad) {
    let failure: unknown = null;
    try { requireCurrentR2Material("change-v2", material, authority); } catch (error) { failure = error; }
    expect(failure).toMatchObject({ orderCode: "STAGE_AUTHORITY_PRECONDITION" });
  }
});
