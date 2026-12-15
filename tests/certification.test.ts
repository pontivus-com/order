// IA26: evidence input validity is determined by current canonical authority,
// never the derived atlas or current renderer. This does not certify visuals.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { Script } from "node:vm";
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

  it("preserves current 18-state automatic-QA reference identity without current human forms", () => {
    // This is static consistency/syntax evidence only, not a rendered or independent UX verdict.
    const entries = manifest.surfaces;
    if (!Array.isArray(entries)) throw new TypeError("IA26 surface inventory missing");
    const acceptance = entries.map((item) => object(item, "SURF")).find((item) =>
      item.id === "SURF-STEP-ACCEPTANCE-001");
    if (acceptance === undefined) throw new TypeError("automatic QA surface missing");
    const currentStates = [
      "verifying", "correction-queued", "verification-held", "stale-authority",
      "source-stale-authority", "no-op-reanalysis", "proof-reanalysis",
      "reconcile-confirmation", "source-reconcile-confirmation", "mixed-candidate",
      "selected-finding", "historical-round", "historical-correction",
      "historical-accepted", "test-copy-result", "test-copy-error", "loading",
      "mutation-conflict",
    ] as const;
    expect(strings(acceptance.states, "current QA states")).toEqual(currentStates);
    const embedded = atlas.match(/"SURF-STEP-ACCEPTANCE-001":\{"states":(\[[^\]]+\]),"defaultState":"([^"]+)"\}/);
    if (embedded?.[1] === undefined) throw new TypeError("embedded QA state map absent");
    const embeddedStates: unknown = JSON.parse(embedded[1]);
    expect(strings(embeddedStates, "embedded QA states")).toEqual(currentStates);
    expect(embedded[2]).toBe("verifying");
    const section = atlas.split('<section class="screen" data-surf="SURF-STEP-ACCEPTANCE-001"')[1]
      ?.split('<section class="screen" data-surf=')[0];
    if (section === undefined) throw new TypeError("QA reference section missing");
    expect(section).toContain("Current settlement");
    expect(section).toContain("Acceptance criteria");
    expect(section).toContain("Candidate and evidence");
    expect(section).toContain("QA findings");
    expect(section).toContain("Review history");
    for (const obsolete of ["Report finding", "Submit findings", "Record retest", "Accept candidate"])
      expect(section).not.toContain(obsolete);
    const script = atlas.match(/<script>([\s\S]*?)<\/script>/)?.[1];
    if (script === undefined) throw new TypeError("reference script missing");
    expect(() => new Script(script)).not.toThrow();
    expect(manifest.status).toBe("stale-derived-comparison-evidence");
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
    expect(actions).toEqual([
      "actions/upload-artifact@ea165f8d65b6e75b540449e92b4886f43607fa02",
      "actions/upload-artifact@ea165f8d65b6e75b540449e92b4886f43607fa02",
    ]);
  });
});
