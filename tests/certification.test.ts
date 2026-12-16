// IA26: evidence input validity is determined by current canonical authority,
// never the derived atlas or current renderer. This does not certify visuals.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { Script, runInNewContext } from "node:vm";
import { transformSync } from "rolldown/utils";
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
    const bytes = readFileSync(path);
    const sourceSha = createHash("sha1").update("blob " + bytes.length + "\0").update(bytes).digest("hex");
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

type CaptureValidator = (
  reference: unknown,
  evidence: unknown,
  comparisons: unknown,
  phase: string | null,
  candidateSha: string,
  currentAuthorityBlobs: Readonly<Record<string, string>>,
) => Readonly<{ requiredStates: number; captures: number }>;

const transpileIsolatedDeclaration = (source: string): string => {
  const transformed = transformSync("ia26-isolated-gate.ts", source, { lang: "ts" });
  if (transformed.errors.length > 0) throw new TypeError("IA26 isolated gate TypeScript transform failed");
  return transformed.code;
};

// Execute the actual pure browser gate without registering Playwright tests in Vitest.
const captureValidator = (): CaptureValidator => {
  const source = readFileSync("tests/browser.spec.ts", "utf8");
  const extract = (startMarker: string, endMarker: string): string => {
    const start = source.indexOf(startMarker);
    const end = source.indexOf(endMarker, start + startMarker.length);
    if (start < 0 || end < 0 || source.indexOf(startMarker, start + 1) >= 0)
      throw new TypeError("browser certification declaration missing or duplicated: " + startMarker);
    return source.slice(start, end);
  };
  const declarations = extract("const phaseSurfaceIds =", "const phases =") + "\n" +
    extract("const certifyCaptureIndex =", "let child:");
  const executable = transpileIsolatedDeclaration(declarations);
  return runInNewContext(executable + "\ncertifyCaptureIndex") as CaptureValidator;
};

type GeometryValidator = (
  actual: Buffer,
  reference: Buffer,
  scope: string,
  viewport: Readonly<{ width: number; height: number }>,
) => Readonly<{ width: number; height: number }>;
const captureGeometryValidator = (): GeometryValidator => {
  const source = readFileSync("tests/browser.spec.ts", "utf8");
  const start = source.indexOf("const certifyPngGeometry =");
  const end = source.indexOf("let child:", start);
  if (start < 0 || end < 0 || source.indexOf("const certifyPngGeometry =", start + 1) >= 0)
    throw new TypeError("browser PNG geometry declaration missing or duplicated");
  const executable = transpileIsolatedDeclaration(source.slice(start, end));
  return runInNewContext(executable + "\ncertifyPngGeometry", { Buffer }) as GeometryValidator;
};

const pngHeader = (width: number, height: number): Buffer => {
  const png = Buffer.alloc(24);
  Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]).copy(png);
  png.write("IHDR", 12, "ascii");
  png.writeUInt32BE(width, 16);
  png.writeUInt32BE(height, 20);
  return png;
};

const syntheticPhaseIndex = () => {
  const reference = structuredClone(manifest);
  reference.status = "active-derived-comparison-evidence";
  const source = object(reference.authority, "synthetic authority");
  const blobs = Object.fromEntries(["p3", "p4", "theme", "design"].map((key) =>
    [key, string(object(source[key], key).blob, key + " blob")]));
  const surface = (reference.surfaces as unknown[]).map((item) => object(item, "SURF"))
    .find((item) => item.id === "SURF-STEP-ACCEPTANCE-001");
  if (surface === undefined) throw new TypeError("IA38 SURF missing");
  const candidateSha = "a".repeat(40);
  const captures = strings(surface.states, "IA38 states").map((state, index) => ({
    id: "ia38-" + index, candidateSha, fixture: "synthetic-index-only",
    runtimeRoute: "/?workItem=work_synthetic", workItemKind: "CHANGE",
    surface: surface.id, state, viewportClass: "medium",
    viewport: { width: 1000, height: 800 }, referenceViewport: { width: 1000, height: 800 },
    theme: "light", effectiveTheme: "light", referenceTheme: "light", referenceEffectiveTheme: "light",
    captureScope: "full-workbench", referenceCaptureScope: "full-workbench",
    selection: { current: "Acceptance", selected: "Acceptance", reached: ["Implementation"] },
    referenceSelection: { current: "Acceptance", selected: "Acceptance", reached: ["Implementation"] },
    currentness: "CURRENT", referenceCurrentness: "CURRENT",
    referenceManifestStatus: reference.status,
    actualPath: "ia38-" + index + "-actual.png", referencePath: "ia38-" + index + "-reference.png",
  }));
  const comparisons = captures.map((row) => ({
    id: row.id, runtime: row.actualPath, reference: row.referencePath,
    scope: row.captureScope, viewport: row.viewport, effectiveTheme: row.effectiveTheme,
  }));
  const evidence = {
    phase: "IA38", candidateSha, authority: reference.authority,
    referenceStatus: reference.status, evidenceOnly: true, captures,
  };
  return { reference, evidence, comparisons, candidateSha, blobs };
};

describe("IA26 capture index certification", () => {
  const certify = captureValidator();
  it("accepts a complete synthetic IA38 phase index without claiming rendered evidence", () => {
    const sample = syntheticPhaseIndex();
    expect(certify(sample.reference, sample.evidence, sample.comparisons,
      "IA38", sample.candidateSha, sample.blobs)).toEqual({ requiredStates: 18, captures: 18 });
  });
  it.each([
    [799, "narrow"], [800, "medium"], [1279, "medium"], [1280, "wide"],
  ] as const)("classifies a %ipx comparison as %s at the P4 boundary", (width, viewportClass) => {
    const sample = syntheticPhaseIndex();
    sample.evidence.captures[0].viewport.width = width;
    sample.evidence.captures[0].referenceViewport.width = width;
    sample.evidence.captures[0].viewportClass = viewportClass;
    expect(certify(sample.reference, sample.evidence, sample.comparisons,
      "IA38", sample.candidateSha, sample.blobs).requiredStates).toBe(18);
  });
  it("refuses a missing required state or 1000px medium comparison", () => {
    const sample = syntheticPhaseIndex();
    sample.evidence.captures.pop(); sample.comparisons.pop();
    expect(() => certify(sample.reference, sample.evidence, sample.comparisons,
      "IA38", sample.candidateSha, sample.blobs)).toThrow(/required signed state missing/);
    const medium = syntheticPhaseIndex();
    for (const row of medium.evidence.captures) {
      row.viewport.width = 1440; row.referenceViewport.width = 1440; row.viewportClass = "wide";
    }
    expect(() => certify(medium.reference, medium.evidence, medium.comparisons,
      "IA38", medium.candidateSha, medium.blobs)).toThrow(/1000px medium/);
  });
  it("refuses duplicate capture or comparison identity", () => {
    const sample = syntheticPhaseIndex();
    sample.evidence.captures.push(structuredClone(sample.evidence.captures[0]));
    sample.comparisons.push(structuredClone(sample.comparisons[0]));
    expect(() => certify(sample.reference, sample.evidence, sample.comparisons,
      "IA38", sample.candidateSha, sample.blobs)).toThrow(/missing or duplicated/);
  });
  it("refuses a comparison index that changes the governed scope", () => {
    const sample = syntheticPhaseIndex();
    sample.comparisons[0].scope = "component-reference";
    expect(() => certify(sample.reference, sample.evidence, sample.comparisons,
      "IA38", sample.candidateSha, sample.blobs)).toThrow(/comparison index differs/);
  });
  it("refuses wrong phase and wrong SURF state", () => {
    const sample = syntheticPhaseIndex();
    sample.evidence.phase = "IA39";
    expect(() => certify(sample.reference, sample.evidence, sample.comparisons,
      "IA38", sample.candidateSha, sample.blobs)).toThrow(/phase differs/);
    sample.evidence.phase = "IA38";
    sample.evidence.captures[0].surface = "SURF-APP-001";
    expect(() => certify(sample.reference, sample.evidence, sample.comparisons,
      "IA38", sample.candidateSha, sample.blobs)).toThrow(/wrong signed phase/);
    sample.evidence.captures[0].surface = "SURF-STEP-ACCEPTANCE-001";
    sample.evidence.captures[0].state = "former-human-form";
    expect(() => certify(sample.reference, sample.evidence, sample.comparisons,
      "IA38", sample.candidateSha, sample.blobs)).toThrow(/state is not declared/);
  });
  it("refuses wrong scope, viewport class or reference dimensions", () => {
    const sample = syntheticPhaseIndex();
    sample.evidence.captures[0].captureScope = "component-reference";
    expect(() => certify(sample.reference, sample.evidence, sample.comparisons,
      "IA38", sample.candidateSha, sample.blobs)).toThrow(/scopes differ/);
    sample.evidence.captures[0].captureScope = "full-workbench";
    sample.evidence.captures[0].viewportClass = "wide";
    expect(() => certify(sample.reference, sample.evidence, sample.comparisons,
      "IA38", sample.candidateSha, sample.blobs)).toThrow(/viewport class differs/);
    sample.evidence.captures[0].viewportClass = "medium";
    sample.evidence.captures[0].referenceViewport.width = 1440;
    expect(() => certify(sample.reference, sample.evidence, sample.comparisons,
      "IA38", sample.candidateSha, sample.blobs)).toThrow(/viewport dimensions differ/);
  });
  it("refuses wrong currentness, selection or effective theme", () => {
    const sample = syntheticPhaseIndex();
    sample.evidence.captures[0].referenceCurrentness = "HISTORICAL";
    expect(() => certify(sample.reference, sample.evidence, sample.comparisons,
      "IA38", sample.candidateSha, sample.blobs)).toThrow(/currentness or selection/);
    sample.evidence.captures[0].referenceCurrentness = "CURRENT";
    sample.evidence.captures[0].referenceSelection.selected = "Implementation";
    expect(() => certify(sample.reference, sample.evidence, sample.comparisons,
      "IA38", sample.candidateSha, sample.blobs)).toThrow(/currentness or selection/);
    sample.evidence.captures[0].referenceSelection.selected = "Acceptance";
    sample.evidence.captures[0].referenceEffectiveTheme = "dark";
    expect(() => certify(sample.reference, sample.evidence, sample.comparisons,
      "IA38", sample.candidateSha, sample.blobs)).toThrow(/themes differ/);
  });
  it("refuses stale or mismatched reference authority and candidate identity", () => {
    const sample = syntheticPhaseIndex();
    sample.reference.status = "stale-derived-comparison-evidence";
    expect(() => certify(sample.reference, sample.evidence, sample.comparisons,
      "IA38", sample.candidateSha, sample.blobs)).toThrow(/not been independently admitted/);
    sample.reference.status = "active-derived-comparison-evidence";
    sample.blobs.p3 = "b".repeat(40);
    expect(() => certify(sample.reference, sample.evidence, sample.comparisons,
      "IA38", sample.candidateSha, sample.blobs)).toThrow(/current p3/);
    sample.blobs.p3 = string(object(object(sample.reference.authority, "authority").p3, "p3").blob, "p3 blob");
    sample.evidence.candidateSha = "c".repeat(40);
    expect(() => certify(sample.reference, sample.evidence, sample.comparisons,
      "IA38", sample.candidateSha, sample.blobs)).toThrow(/candidate differs/);
  });
});

describe("IA27/28 signed shell producer index", () => {
  const certify = captureValidator();
  const sample = () => {
    const baseline = syntheticPhaseIndex();
    const surfaces = (baseline.reference.surfaces as unknown[]).map((item) => object(item, "SURF"))
      .filter((item) => ["SURF-APP-001", "SURF-QUEUE-001", "SURF-CREATE-001", "SURF-WI-001",
        "SURF-WI-CONTEXT-001"].includes(string(item.id, "SURF id")));
    const captures = surfaces.flatMap((surface) => strings(surface.states, "SURF states").map((state) => {
      const scopes = surface.stateCaptureScopes === undefined ? null : object(surface.stateCaptureScopes, "state scopes");
      const scope = scopes?.[state] ?? surface.captureScope;
      const id = string(surface.id, "SURF id") + "-" + state;
      const selection = { current: "AWAITING_ACCEPTANCE", selected: "AWAITING_ACCEPTANCE", reached: ["AWAITING_ACCEPTANCE"] };
      return {
        id, candidateSha: baseline.candidateSha, fixture: "synthetic-index-only",
        runtimeRoute: "/?workItem=work_synthetic", workItemKind: "CHANGE",
        surface: surface.id, state, viewportClass: "medium",
        viewport: { width: 1000, height: 800 }, referenceViewport: { width: 1000, height: 800 },
        theme: "light", effectiveTheme: "light", referenceTheme: "light", referenceEffectiveTheme: "light",
        captureScope: scope, referenceCaptureScope: scope, selection,
        referenceSelection: structuredClone(selection), currentness: "CURRENT", referenceCurrentness: "CURRENT",
        referenceManifestStatus: baseline.reference.status,
        actualPath: id + "-actual.png", referencePath: id + "-reference.png",
      };
    }));
    const comparisons = captures.map((row) => ({
      id: row.id, runtime: row.actualPath, reference: row.referencePath,
      scope: row.captureScope, viewport: row.viewport, effectiveTheme: row.effectiveTheme,
    }));
    const evidence = {
      phase: "IA27_28", candidateSha: baseline.candidateSha,
      authority: baseline.reference.authority, referenceStatus: baseline.reference.status,
      evidenceOnly: true, captures,
    };
    return { ...baseline, evidence, comparisons };
  };
  it("accepts exactly 22 declared IA27/28 states with each 1000px medium comparison index", () => {
    const value = sample();
    expect(certify(value.reference, value.evidence, value.comparisons,
      "IA27_28", value.candidateSha, value.blobs)).toEqual({ requiredStates: 22, captures: 22 });
  });
  it("refuses missing or wrong IA27/28 state and wrong component scope", () => {
    const missing = sample();
    missing.evidence.captures.pop(); missing.comparisons.pop();
    expect(() => certify(missing.reference, missing.evidence, missing.comparisons,
      "IA27_28", missing.candidateSha, missing.blobs)).toThrow(/required signed state missing/);
    const wrong = sample();
    wrong.evidence.captures[0]!.state = "unselected-shell";
    expect(() => certify(wrong.reference, wrong.evidence, wrong.comparisons,
      "IA27_28", wrong.candidateSha, wrong.blobs)).toThrow(/state is not declared/);
    const scope = sample();
    const toolbar = scope.evidence.captures.find((row) => row.state === "toolbar-queue");
    if (toolbar === undefined) throw new TypeError("toolbar comparison missing");
    toolbar.captureScope = "full-workbench";
    expect(() => certify(scope.reference, scope.evidence, scope.comparisons,
      "IA27_28", scope.candidateSha, scope.blobs)).toThrow(/scopes differ/);
  });
});

describe("IA29 signed document and confirmation producer index", () => {
  const certify = captureValidator();
  const owned = ["SURF-STEP-WR-001", "SURF-MAT-SOURCE-001", "SURF-MAT-DOC-001",
    "SURF-MAT-DOC-RO-001", "SURF-CONF-DIRTY-DEST-001", "SURF-CONF-DIRTY-MATERIAL-001",
    "SURF-CONF-ARCHIVE-001", "SURF-CONF-DOC-GIT-001"];
  const sample = () => {
    const baseline = syntheticPhaseIndex();
    const surfaces = (baseline.reference.surfaces as unknown[]).map((item) => object(item, "SURF"))
      .filter((item) => owned.includes(string(item.id, "SURF id")));
    const captures = surfaces.flatMap((surface) => strings(surface.states, "SURF states").map((state) => {
      const id = string(surface.id, "SURF id") + "-" + state;
      const selection = { current: "R1", selected: "R1", reached: ["Work request", "Research"] };
      return {
        id, candidateSha: baseline.candidateSha, fixture: "synthetic-index-only",
        runtimeRoute: "/?workItem=work_synthetic", workItemKind: "CHANGE",
        surface: surface.id, state, viewportClass: "medium",
        viewport: { width: 1000, height: 800 }, referenceViewport: { width: 1000, height: 800 },
        theme: "light", effectiveTheme: "light", referenceTheme: "light", referenceEffectiveTheme: "light",
        captureScope: surface.captureScope, referenceCaptureScope: surface.captureScope,
        selection, referenceSelection: structuredClone(selection), currentness: "CURRENT", referenceCurrentness: "CURRENT",
        referenceManifestStatus: baseline.reference.status,
        actualPath: id + "-actual.png", referencePath: id + "-reference.png",
      };
    }));
    const comparisons = captures.map((row) => ({
      id: row.id, runtime: row.actualPath, reference: row.referencePath,
      scope: row.captureScope, viewport: row.viewport, effectiveTheme: row.effectiveTheme,
    }));
    return { ...baseline, evidence: {
      phase: "IA29", candidateSha: baseline.candidateSha, authority: baseline.reference.authority,
      referenceStatus: baseline.reference.status, evidenceOnly: true, captures,
    }, comparisons };
  };
  it("accepts exactly 22 declared IA29 states with 1000px medium comparisons", () => {
    const value = sample();
    expect(certify(value.reference, value.evidence, value.comparisons,
      "IA29", value.candidateSha, value.blobs)).toEqual({ requiredStates: 22, captures: 22 });
  });
  it("refuses missing, duplicate, wrong-phase, wrong-state and wrong-scope IA29 evidence", () => {
    const missing = sample();
    missing.evidence.captures.pop(); missing.comparisons.pop();
    expect(() => certify(missing.reference, missing.evidence, missing.comparisons,
      "IA29", missing.candidateSha, missing.blobs)).toThrow(/required signed state missing/);
    const duplicate = sample();
    duplicate.evidence.captures.push({ ...duplicate.evidence.captures[0]! });
    duplicate.comparisons.push({ ...duplicate.comparisons[0]! });
    expect(() => certify(duplicate.reference, duplicate.evidence, duplicate.comparisons,
      "IA29", duplicate.candidateSha, duplicate.blobs)).toThrow(/comparison index is missing or duplicated/);
    const wrongPhase = sample();
    wrongPhase.evidence.captures[0]!.surface = "SURF-APP-001";
    expect(() => certify(wrongPhase.reference, wrongPhase.evidence, wrongPhase.comparisons,
      "IA29", wrongPhase.candidateSha, wrongPhase.blobs)).toThrow(/wrong signed phase/);
    const wrongState = sample();
    wrongState.evidence.captures[0]!.state = "fabricated";
    expect(() => certify(wrongState.reference, wrongState.evidence, wrongState.comparisons,
      "IA29", wrongState.candidateSha, wrongState.blobs)).toThrow(/state is not declared/);
    const wrongScope = sample();
    const confirmation = wrongScope.evidence.captures.find((row) => row.surface === "SURF-CONF-ARCHIVE-001");
    if (confirmation === undefined) throw new TypeError("archive comparison missing");
    confirmation.captureScope = "full-workbench";
    expect(() => certify(wrongScope.reference, wrongScope.evidence, wrongScope.comparisons,
      "IA29", wrongScope.candidateSha, wrongScope.blobs)).toThrow(/scopes differ/);
  });
});

describe("IA30 signed productive-stage producer index", () => {
  const certify = captureValidator();
  const owned = ["SURF-STEP-R1-001", "SURF-STEP-R2-001", "SURF-STEP-DESIGN-001",
    "SURF-STEP-PLAN-001", "SURF-MAT-ACTIVITY-001"];
  it("projects the exact reached stages through current Acceptance", () => {
    const source = readFileSync("tests/browser.spec.ts", "utf8");
    const start = source.indexOf("const shellStageLabel =");
    const end = source.indexOf("const prepareShellState =", start);
    if (start < 0 || end < 0) throw new TypeError("capture stage projection declaration missing");
    const reached = runInNewContext(
      transpileIsolatedDeclaration(source.slice(start, end)) + "\nreachedStageLabels",
    ) as (stage: string) => readonly string[];
    const labels = ["Work request", "Research", "Requirements", "Solution design",
      "Implementation plan", "Readiness review", "Approval", "Implementation", "Acceptance"];
    for (const [stage, count] of [
      ["IDEA", 1], ["R1", 2], ["R2", 3], ["DESIGN", 4], ["PLAN", 5],
      ["AWAITING_ACCEPTANCE", 9],
    ] as const) expect([...reached(stage)]).toEqual(labels.slice(0, count));
  });
  const sample = () => {
    const baseline = syntheticPhaseIndex();
    const surfaces = (baseline.reference.surfaces as unknown[]).map((item) => object(item, "SURF"))
      .filter((item) => owned.includes(string(item.id, "SURF id")));
    const captures = surfaces.flatMap((surface) => strings(surface.states, "SURF states").map((state) => {
      const id = string(surface.id, "SURF id") + "-" + state;
      const selection = { current: "R1", selected: "R1", reached: ["Work request", "Research"] };
      return {
        id, candidateSha: baseline.candidateSha, fixture: "synthetic-index-only",
        runtimeRoute: "/?workItem=work_synthetic", workItemKind: "CHANGE",
        surface: surface.id, state, viewportClass: "medium",
        viewport: { width: 1000, height: 800 }, referenceViewport: { width: 1000, height: 800 },
        theme: "light", effectiveTheme: "light", referenceTheme: "light", referenceEffectiveTheme: "light",
        captureScope: surface.captureScope, referenceCaptureScope: surface.captureScope,
        selection, referenceSelection: structuredClone(selection),
        currentness: "CURRENT", referenceCurrentness: "CURRENT",
        referenceManifestStatus: baseline.reference.status,
        actualPath: id + "-actual.png", referencePath: id + "-reference.png",
      };
    }));
    const comparisons = captures.map((row) => ({
      id: row.id, runtime: row.actualPath, reference: row.referencePath,
      scope: row.captureScope, viewport: row.viewport, effectiveTheme: row.effectiveTheme,
    }));
    return { ...baseline, evidence: {
      phase: "IA30", candidateSha: baseline.candidateSha, authority: baseline.reference.authority,
      referenceStatus: baseline.reference.status, evidenceOnly: true, captures,
    }, comparisons };
  };
  it("accepts exactly 20 declared IA30 states with 1000px medium comparisons", () => {
    const value = sample();
    expect(certify(value.reference, value.evidence, value.comparisons,
      "IA30", value.candidateSha, value.blobs)).toEqual({ requiredStates: 20, captures: 20 });
  });
  it("refuses missing, duplicated, wrong-state and wrong-scope IA30 comparisons", () => {
    const missing = sample();
    missing.evidence.captures.pop(); missing.comparisons.pop();
    expect(() => certify(missing.reference, missing.evidence, missing.comparisons,
      "IA30", missing.candidateSha, missing.blobs)).toThrow(/required signed state missing/);
    const duplicate = sample();
    duplicate.evidence.captures.push({ ...duplicate.evidence.captures[0]! });
    duplicate.comparisons.push({ ...duplicate.comparisons[0]! });
    expect(() => certify(duplicate.reference, duplicate.evidence, duplicate.comparisons,
      "IA30", duplicate.candidateSha, duplicate.blobs)).toThrow(/comparison index is missing or duplicated/);
    const wrongState = sample();
    wrongState.evidence.captures[0]!.state = "fabricated";
    expect(() => certify(wrongState.reference, wrongState.evidence, wrongState.comparisons,
      "IA30", wrongState.candidateSha, wrongState.blobs)).toThrow(/state is not declared/);
    const wrongScope = sample();
    wrongScope.evidence.captures[0]!.captureScope = "component-reference";
    expect(() => certify(wrongScope.reference, wrongScope.evidence, wrongScope.comparisons,
      "IA30", wrongScope.candidateSha, wrongScope.blobs)).toThrow(/scopes differ/);
  });
});

describe("IA31 signed Readiness Approval and Proposal producer index", () => {
  const certify = captureValidator();
  const owned = ["SURF-STEP-R3-001", "SURF-STEP-APPROVAL-001",
    "SURF-MAT-PROPOSAL-001", "SURF-MAT-APPROVAL-TASK-001"];
  const sample = () => {
    const baseline = syntheticPhaseIndex();
    const surfaces = (baseline.reference.surfaces as unknown[]).map((item) => object(item, "SURF"))
      .filter((item) => owned.includes(string(item.id, "SURF id")));
    const captures = surfaces.flatMap((surface) => strings(surface.states, "SURF states").map((state) => {
      const id = string(surface.id, "SURF id") + "-" + state;
      const stateSelections = surface.stateSelections === undefined ? null :
        object(surface.stateSelections, "state selections");
      const declaredSelection = stateSelections?.[state] === undefined ? null :
        object(stateSelections[state], "state selection");
      const selection = { current: declaredSelection?.current ?? "Approval",
        selected: declaredSelection?.selected ?? "Approval", reached: ["Work request", "Research",
        "Requirements", "Solution design", "Implementation plan", "Readiness review", "Approval"] };
      return {
        id, candidateSha: baseline.candidateSha, fixture: "synthetic-index-only",
        runtimeRoute: "/?workItem=work_synthetic", workItemKind: "CHANGE",
        surface: surface.id, state, viewportClass: "medium",
        viewport: { width: 1000, height: 800 }, referenceViewport: { width: 1000, height: 800 },
        theme: "light", effectiveTheme: "light", referenceTheme: "light", referenceEffectiveTheme: "light",
        captureScope: surface.captureScope, referenceCaptureScope: surface.captureScope,
        selection, referenceSelection: structuredClone(selection),
        currentness: "CURRENT", referenceCurrentness: "CURRENT",
        referenceManifestStatus: baseline.reference.status,
        actualPath: id + "-actual.png", referencePath: id + "-reference.png",
      };
    }));
    const comparisons = captures.map((row) => ({
      id: row.id, runtime: row.actualPath, reference: row.referencePath,
      scope: row.captureScope, viewport: row.viewport, effectiveTheme: row.effectiveTheme,
    }));
    return { ...baseline, evidence: {
      phase: "IA31", candidateSha: baseline.candidateSha, authority: baseline.reference.authority,
      referenceStatus: baseline.reference.status, evidenceOnly: true, captures,
    }, comparisons };
  };
  it("accepts exactly 14 declared IA31 states with 1000px medium comparisons", () => {
    const value = sample();
    expect(certify(value.reference, value.evidence, value.comparisons,
      "IA31", value.candidateSha, value.blobs)).toEqual({ requiredStates: 14, captures: 14 });
  });
  it("refuses missing, duplicated, wrong-state and wrong-scope IA31 comparisons", () => {
    const missing = sample();
    missing.evidence.captures.pop(); missing.comparisons.pop();
    expect(() => certify(missing.reference, missing.evidence, missing.comparisons,
      "IA31", missing.candidateSha, missing.blobs)).toThrow(/required signed state missing/);
    const duplicate = sample();
    duplicate.evidence.captures.push({ ...duplicate.evidence.captures[0]! });
    duplicate.comparisons.push({ ...duplicate.comparisons[0]! });
    expect(() => certify(duplicate.reference, duplicate.evidence, duplicate.comparisons,
      "IA31", duplicate.candidateSha, duplicate.blobs)).toThrow(/comparison index is missing or duplicated/);
    const wrongState = sample();
    wrongState.evidence.captures[0]!.state = "fabricated";
    expect(() => certify(wrongState.reference, wrongState.evidence, wrongState.comparisons,
      "IA31", wrongState.candidateSha, wrongState.blobs)).toThrow(/state is not declared/);
    const wrongScope = sample();
    const task = wrongScope.evidence.captures.find((row) => row.surface === "SURF-MAT-APPROVAL-TASK-001");
    if (task === undefined) throw new TypeError("Approval task comparison missing");
    task.captureScope = "full-workbench";
    expect(() => certify(wrongScope.reference, wrongScope.evidence, wrongScope.comparisons,
      "IA31", wrongScope.candidateSha, wrongScope.blobs)).toThrow(/scopes differ/);
  });
});

describe("IA32 signed Implementation task and attempt producer index", () => {
  const certify = captureValidator();
  const owned = ["SURF-STEP-EXEC-001", "SURF-MAT-EXEC-TASK-001"];
  const sample = () => {
    const baseline = syntheticPhaseIndex();
    const surfaces = (baseline.reference.surfaces as unknown[]).map((item) => object(item, "SURF"))
      .filter((item) => owned.includes(string(item.id, "SURF id")));
    const captures = surfaces.flatMap((surface) => strings(surface.states, "SURF states").flatMap((state) => {
      const attempts = state === "validation-recorded" ? ["builder-1", "reviewer-2"] : [null];
      return attempts.map((attempt) => {
        const id = string(surface.id, "SURF id") + "-" + state + "-" + (attempt ?? "none");
        const selection = { current: state === "validation-recorded" ? "Acceptance" : "Implementation",
          selected: "Implementation", reached: ["Work request", "Research", "Requirements",
            "Solution design", "Implementation plan", "Readiness review", "Approval", "Implementation"] };
        return {
          id, candidateSha: baseline.candidateSha, fixture: "synthetic-index-only",
          runtimeRoute: "/?workItem=work_synthetic", workItemKind: "CHANGE",
          surface: surface.id, state, referenceQuery: attempt === null ? {} : { attempt },
          viewportClass: "medium", viewport: { width: 1000, height: 800 },
          referenceViewport: { width: 1000, height: 800 },
          theme: "light", effectiveTheme: "light", referenceTheme: "light", referenceEffectiveTheme: "light",
          captureScope: surface.captureScope, referenceCaptureScope: surface.captureScope,
          selection, referenceSelection: structuredClone(selection),
          currentness: "HISTORICAL", referenceCurrentness: "HISTORICAL",
          referenceManifestStatus: baseline.reference.status,
          actualPath: id + "-actual.png", referencePath: id + "-reference.png",
        };
      });
    }));
    const comparisons = captures.map((row) => ({
      id: row.id, runtime: row.actualPath, reference: row.referencePath,
      scope: row.captureScope, viewport: row.viewport, effectiveTheme: row.effectiveTheme,
    }));
    return { ...baseline, evidence: {
      phase: "IA32", candidateSha: baseline.candidateSha, authority: baseline.reference.authority,
      referenceStatus: baseline.reference.status, evidenceOnly: true, captures,
    }, comparisons };
  };
  it("accepts exactly 13 states and both Builder-1 and Reviewer-2 validation comparisons", () => {
    const value = sample();
    expect(certify(value.reference, value.evidence, value.comparisons,
      "IA32", value.candidateSha, value.blobs)).toEqual({ requiredStates: 13, captures: 15 });
  });
  it("refuses missing, duplicated, wrong-state, wrong-scope and missing attempt comparisons", () => {
    const missing = sample();
    missing.evidence.captures.pop(); missing.comparisons.pop();
    expect(() => certify(missing.reference, missing.evidence, missing.comparisons,
      "IA32", missing.candidateSha, missing.blobs)).toThrow(/required signed state missing/);
    const duplicate = sample();
    duplicate.evidence.captures.push({ ...duplicate.evidence.captures[0]! });
    duplicate.comparisons.push({ ...duplicate.comparisons[0]! });
    expect(() => certify(duplicate.reference, duplicate.evidence, duplicate.comparisons,
      "IA32", duplicate.candidateSha, duplicate.blobs)).toThrow(/comparison index is missing or duplicated/);
    const wrongState = sample();
    wrongState.evidence.captures[0]!.state = "invented";
    expect(() => certify(wrongState.reference, wrongState.evidence, wrongState.comparisons,
      "IA32", wrongState.candidateSha, wrongState.blobs)).toThrow(/state is not declared/);
    const wrongScope = sample();
    wrongScope.evidence.captures[0]!.captureScope = "component-reference";
    expect(() => certify(wrongScope.reference, wrongScope.evidence, wrongScope.comparisons,
      "IA32", wrongScope.candidateSha, wrongScope.blobs)).toThrow(/scopes differ/);
    const attempt = sample();
    const reviewer = attempt.evidence.captures.find((row) => row.state === "validation-recorded" &&
      row.referenceQuery.attempt === "reviewer-2");
    if (reviewer === undefined) throw new TypeError("Reviewer-2 synthetic comparison missing");
    reviewer.referenceQuery = {};
    expect(() => certify(attempt.reference, attempt.evidence, attempt.comparisons,
      "IA32", attempt.candidateSha, attempt.blobs)).toThrow(/lacks exact attempt/);
  });
});

describe("IA26 capture PNG geometry certification", () => {
  const certify = captureGeometryValidator();
  it.each(["primary-composition", "component-reference"])(
    "accepts matching %s crops smaller than the page viewport", (scope) => {
      expect(certify(pngHeader(480, 320), pngHeader(480, 320), scope,
        { width: 1000, height: 800 })).toEqual({ width: 480, height: 320 });
    },
  );
  it("refuses different actual and reference crop geometry", () => {
    expect(() => certify(pngHeader(480, 320), pngHeader(481, 320),
      "component-reference", { width: 1000, height: 800 })).toThrow(/geometry differ/);
  });
  it("requires a full-workbench capture to match the page viewport", () => {
    expect(certify(pngHeader(1000, 800), pngHeader(1000, 800),
      "full-workbench", { width: 1000, height: 800 })).toEqual({ width: 1000, height: 800 });
    expect(() => certify(pngHeader(480, 320), pngHeader(480, 320),
      "full-workbench", { width: 1000, height: 800 })).toThrow(/page viewport/);
  });
});
