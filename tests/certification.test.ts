// IA26: evidence input validity is determined by current canonical authority,
// never the derived atlas or current renderer. This does not certify visuals.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const object = (input: unknown, label: string): Record<string, unknown> => {
  if (input === null || typeof input !== "object" || Array.isArray(input))
    throw new TypeError(label + " is not a record");
  return input as Record<string, unknown>;
};
const string = (input: unknown, label: string): string => {
  if (typeof input !== "string" || input.length === 0)
    throw new TypeError(label + " is not a nonempty string");
  return input;
};
const strings = (input: unknown, label: string): readonly string[] => {
  if (!Array.isArray(input) || input.some((item) => typeof item !== "string"))
    throw new TypeError(label + " is not a string list");
  return input;
};
const manifest = object(
  JSON.parse(readFileSync("docs/references/workbench-ui/reference-manifest.json", "utf8")) as unknown,
  "IA26 reference manifest",
);
const atlas = readFileSync("docs/references/workbench-ui/reference-atlas.html", "utf8");
const paths = object(manifest.authority, "IA26 authority");
const currentMismatch = (): readonly string[] =>
  (["p3", "p4", "theme", "design"] as const).flatMap((key) => {
    const binding = object(paths[key], key);
    const path = string(binding.path, key + " path");
    const sourceSha = execFileSync("git", ["hash-object", "--", path], { encoding: "utf8" }).trim();
    return string(binding.blob, key + " blob") === sourceSha ? [] : [key];
  });

describe("IA26 authority-bound rendered certification", () => {
  it("retains the exact 38 declared reference surfaces and comparable scopes", () => {
    expect(manifest.schemaVersion).toBe(1);
    expect(manifest.semanticAuthority).toBe(false);
    expect(manifest.source).toBe("docs/references/workbench-ui/reference-atlas.html");
    const entries = manifest.surfaces;
    if (!Array.isArray(entries)) throw new TypeError("IA26 surfaces are missing");
    expect(entries).toHaveLength(38);
    const ids = entries.map((raw, index) => {
      const item = object(raw, "surface " + index);
      const id = string(item.id, "surface identity");
      expect(id).toMatch(/^SURF-[A-Z0-9-]+$/);
      expect(item.source).toBe("reference-atlas.html");
      expect(item.selector).toBe('[data-surf="' + id + '"]');
      const states = strings(item.states, id + " states");
      expect(states.length).toBeGreaterThan(0);
      expect(new Set(states).size).toBe(states.length);
      expect(strings(item.viewports, id + " viewports")).toEqual(["wide", "medium", "narrow"]);
      expect(strings(item.themes, id + " themes")).toEqual(["light", "dark", "system"]);
      const scope = string(item.captureScope, id + " scope");
      const scopes = ["full-workbench", "primary-composition", "component-reference"];
      expect(scopes).toContain(scope);
      if (item.stateCaptureScopes !== undefined) {
        const perState = object(item.stateCaptureScopes, id + " state scopes");
        for (const [state, stateScope] of Object.entries(perState)) {
          expect(states).toContain(state);
          expect(scopes).toContain(stateScope);
        }
      }
      return id;
    });
    expect(new Set(ids).size).toBe(38);
    const rendered = [...atlas.matchAll(/<section class="screen" data-surf="(SURF-[A-Z0-9-]+)"/g)]
      .map((match) => match[1]);
    expect(rendered).toHaveLength(38);
    expect(new Set(rendered).size).toBe(38);
    expect([...rendered].sort()).toEqual([...ids].sort());
    expect(manifest.fixturePolicy).toMatchObject({
      kind: "canonical-semantic-placeholder",
      runtimeEvidence: false,
    });
  });

  it("classifies material P3/P4/theme authority drift instead of treating stale references as evidence", () => {
    const mismatches = currentMismatch();
    expect(manifest.status).toBe(
      mismatches.length === 0 ? "active-derived-comparison-evidence" : "stale-derived-comparison-evidence",
    );
    // The static reference must never be mistaken for proof of real Runs or
    // Workbench interactions, even if all authority identities are current.
    expect(object(manifest.fixturePolicy, "fixture policy").runtimeEvidence).toBe(false);
  });

  it("refuses IA26 final capture when comparison authority is stale", () => {
    // A genuinely current corpus is a prerequisite, not sufficient acceptance:
    // populated runtime captures and independent three-axis QA still follow.
    expect(currentMismatch(), "Reconcile and review changed P3/P4/theme atlas inputs").toEqual([]);
    expect(manifest.status).toBe("active-derived-comparison-evidence");
  });

  it("permits only the pinned first-party CI artifact uploader", () => {
    const workflow = readFileSync(".github/workflows/ci.yml", "utf8");
    const actions = [...workflow.matchAll(/^\s+uses:\s+(\S+)/gm)].map((match) => match[1]);
    expect(actions).toEqual(["actions/upload-artifact@ea165f8d65b6e75b540449e92b4886f43607fa02"]);
  });
});
