import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import {
  parseAgentInstructionsConfig,
  serializeAgentInstructionsConfig,
  parseSkillLibrarySourceCatalog,
  curatedSkillSourceIdentity,
  validateSkillSourceRecords,
  findAssignment,
  findBoundInstructionMethod,
  resolveInstructionMethod,
  resolveTaskInstructionMethods,
  resolveEffectiveInstructionModel,
  renderInstructionMethod,
  selectProjectEffectiveMethod,
  previewProjectEffectiveMethod,
  exactProjectSettings,
  projectConditionalIsAdmitted,
  projectModelReadiness,
  runInstructionProvenance,
  parseProjectAgentInstructionsConfig,
} from "../src/core/agent-instructions.ts";
import {
  AgentInstructionsConfigSchema,
  AgentInstructionsConfigV3Schema,
  HistoricalOrderConfigSchema,
  InstructionBindingSchema,
  InstructionBindingV3Schema,
  InstructionBindingReferenceV3Schema,
  OrderConfigV5Schema,
  ProjectModelReadinessSchema,
  RunInstructionProvenanceSchema,
  Sha256Schema,
  InstructionBindingReferenceSchema,
  ProviderPreparedRequestSchema,
  ProviderSubmissionSchema,
} from "../src/core/contracts.ts";
import {
  readAgentSkillLibrary,
  agentSkillLibrarySha256,
} from "../src/shell/agent-instructions-config.ts";

const resourcePath = new URL(
  "../resources/agent-instructions.json",
  import.meta.url,
);
const raw = readFileSync(resourcePath, "utf8");
const designPath = new URL(
  "../docs/order/work-items/work_1b6f557c-689e-4f51-9b20-7e9bbd7a3e05/solution-design.md",
  import.meta.url,
);
const config = JSON.parse(raw) as {
  version: number;
  skills: { id: string; name: string; markdown: string }[];
  prompts: { id: string; name: string; markdown: string }[];
  assignments: {
    kind: string;
    stage: string;
    role: string;
    qa: boolean;
    promptId: string;
    required: string[];
    conditional: { skillId: string; projectId: string; concernId: string }[];
  }[];
};

describe("shipped agent-instructions resource (D05.7)", () => {
  it("is byte-exact UTF-8/LF with a final newline and no CRLF/NUL", () => {
    expect(raw.endsWith("\n")).toBe(true);
    expect(raw.includes("\r")).toBe(false);
    expect(raw.includes("\0")).toBe(false);
    expect(config.version).toBe(2);
    expect(AgentInstructionsConfigSchema.safeParse(JSON.parse(raw)).success).toBe(true);
    const design = readFileSync(designPath, "utf8");
    expect(design).toContain("#### D05.7 — Governed library and initial defaults");
    expect(design).toContain("13 prompt IDs and 22 assignment keys");
  });

  it("ships the exact fixed inventory", () => {
    expect(config.skills).toHaveLength(22);
    expect(config.prompts).toHaveLength(13);
    expect(config.assignments).toHaveLength(22);
    expect(new Set(config.skills.map((s) => s.id)).size).toBe(22);
    expect(new Set(config.prompts.map((p) => p.id)).size).toBe(13);
    const origins = config.skills.map(
      (s) => (s as { origin?: { kind: string } }).origin?.kind,
    );
    expect(origins.filter((kind) => kind === "LOCAL")).toHaveLength(12);
    expect(origins.filter((kind) => kind === "CURATED")).toHaveLength(10);
  });

  it("has unique assignment keys and nonempty method text", () => {
    const keys = config.assignments.map(
      (a) => `${a.kind}/${a.stage}/${a.role}/${a.qa}`,
    );
    expect(new Set(keys).size).toBe(keys.length);
    for (const item of [...config.skills, ...config.prompts]) {
      expect(item.name.length).toBeGreaterThan(0);
      expect(item.markdown.trim().length).toBeGreaterThan(0);
      expect(item.markdown.includes("\0")).toBe(false);
    }
  });

  it("ships only project-neutral workflow defaults; conditional skills require explicit registration and selection", () => {
    const skills = new Set(config.skills.map((skill) => skill.id));
    const prompts = new Set(config.prompts.map((prompt) => prompt.id));
    expect(config.assignments.flatMap((assignment) => assignment.conditional)).toEqual([]);
    expect(config.assignments.flatMap((assignment) => assignment.required)).toHaveLength(41);
    expect(raw).not.toContain('"projectId": "order"');
    for (const assignment of config.assignments) {
      expect(prompts.has(assignment.promptId)).toBe(true);
      for (const id of assignment.required) expect(skills.has(id)).toBe(true);
    }
  });

  it("U2-DEC06-LIBRARY-CONTRACT-CATALOG", () => {
    const bytes = new Uint8Array(
      readFileSync(
        new URL("../resources/agent-skill-library.json", import.meta.url),
      ),
    );
    const catalog = parseSkillLibrarySourceCatalog(bytes);
    expect(catalog.records).toHaveLength(10);
    expect(agentSkillLibrarySha256()).toBe(
      Sha256Schema.parse(
        "sha256:cb095c239c6eb53fc783ea6ae769b1290ab8cf381abdb7ab874c0cef7c61d9d6",
      ),
    );
    // The browser-visible parsed catalog is the same immutable packaged catalog.
    expect(readAgentSkillLibrary()).toEqual(catalog);
    const byId = new Map(catalog.records.map((record) => [record.sourceId, record]));
    const parsed = parseAgentInstructionsConfig(new TextEncoder().encode(raw));
    let curatedCount = 0;
    for (const skill of parsed.skills) {
      if (!("origin" in skill) || skill.origin.kind !== "CURATED") continue;
      curatedCount += 1;
      const record = byId.get(skill.origin.sourceId);
      expect(record).toBeDefined();
      expect(skill.id).toBe(record!.sourceId);
      expect(skill.name).toBe(record!.name);
      expect(skill.markdown).toBe(record!.markdown);
      expect(curatedSkillSourceIdentity(record!)).toBe(
        curatedSkillSourceIdentity(byId.get(skill.origin.sourceId)!),
      );
      expect(record!.sha256).toBe(
        Sha256Schema.parse(
          `sha256:${createHash("sha256").update(record!.markdown).digest("hex")}`,
        ),
      );
      expect(record!.license.length).toBeGreaterThan(0);
      expect(record!.notices).toBeDefined();
      expect(record!.repository.length).toBeGreaterThan(0);
      expect(record!.commit).toMatch(/^[0-9a-f]{40}$/);
    }
    expect(curatedCount).toBe(10);
    // Substantive source/competency qualification, not structure or checksum
    // alone: each immutable record has a reviewed disposition at the R1 owner
    // and the D05.7 closure records the effective-content audit.
    const researchPath = new URL(
      "../docs/order/work-items/work_1b6f557c-689e-4f51-9b20-7e9bbd7a3e05/research.md",
      import.meta.url,
    );
    const research = readFileSync(researchPath, "utf8");
    const section = research.slice(
      research.indexOf("### 2026-12-06 source and competency qualification"),
    );
    for (const record of catalog.records) {
      expect(section).toContain(record.sourceId);
    }
    expect(section).toContain("MIT license blob");
    expect(section).toContain("18 included supporting-reference blobs");
    expect(section).toContain("Qualified for");
    const closure = readFileSync(designPath, "utf8");
    expect(closure).toContain("2026-12-06 closure disposition (D05.7 owner)");

    // Effective-content exclusions are proved on the immutable record bytes,
    // not by document phrases or count/checksum adequacy.
    const adversarial = byId.get("moka/adversarial-tester");
    expect(adversarial).toBeDefined();
    expect(adversarial!.sha256.startsWith("sha256:4007860141dde67")).toBe(true);
    for (const excluded of [
      "Verdict: don't merge",
      "Verdict: merge",
      "blocks the merge",
      "Read the acceptance criteria and the repo's `CLAUDE.md` or `AGENTS.md` FIRST",
      "The repo standards: the path of the repo's",
    ]) {
      expect(adversarial!.markdown).not.toContain(excluded);
    }
    // The only permitted mention is the recorded boundary-exclusion line, not
    // an operative instruction to treat those files as authority.
    expect(
      adversarial!.markdown.split("\n").filter((line) =>
        line.includes("CLAUDE.md") || line.includes("AGENTS.md")),
    ).toEqual([
      "- Source directive excluded: Checking against a repository CLAUDE.md/AGENTS.md as authority",
    ]);
    const writeGreatSkill = byId.get("moka/write-great-skill");
    expect(writeGreatSkill).toBeDefined();
    expect(writeGreatSkill!.sha256.startsWith("sha256:fe9f437fcdb4b26")).toBe(true);
    for (const excluded of [
      "set -euo pipefail",
      "3 of 3 fire",
      "script prints PASS",
      "needs the `claude` CLI",
    ]) {
      expect(writeGreatSkill!.markdown).not.toContain(excluded);
    }
  });

  it("U2-DEC06-LIBRARY-CONTRACT-SEED", () => {
    const parsed = parseAgentInstructionsConfig(new TextEncoder().encode(raw));
    const sha256Text = (text: string) =>
      Sha256Schema.parse(
        `sha256:${createHash("sha256").update(text).digest("hex")}`,
      );
    const catalog = readAgentSkillLibrary();
    const keys = parsed.assignments.map(
      (a) => `${a.kind}/${a.stage}/${a.role}/${a.qa ? "QA" : "ORDINARY"}`,
    );
    expect(new Set(keys).size).toBe(22);
    expect(parsed.prompts).toHaveLength(13);
    expect(() => validateSkillSourceRecords(parsed, catalog, sha256Text)).not.toThrow();
    type WithOrigin = { origin?: { kind: string; sourceId?: string } };
    const curated = parsed.skills.find(
      (skill) => (skill as WithOrigin).origin?.kind === "CURATED",
    );
    expect(curated).toBeDefined();
    const curatedSourceId = (curated as WithOrigin | undefined)?.origin?.sourceId ?? "";
    const withSkill = (origin: unknown, markdown: string) =>
      ({ ...parsed, skills: [{ id: "research", name: "Research", markdown, origin }] }) as
        Parameters<typeof validateSkillSourceRecords>[0];
    expect(() =>
      validateSkillSourceRecords(
        withSkill({ kind: "CURATED", sourceId: "moka/unknown" }, "# tampered"),
        catalog,
        sha256Text,
      ),
    ).toThrow(/no reviewed source record/);
    expect(() =>
      validateSkillSourceRecords(
        withSkill(
          { kind: "CURATED", sourceId: curatedSourceId },
          "# tampered",
        ),
        catalog,
        sha256Text,
      ),
    ).toThrow(/does not match its immutable source record/);
  });

  it("U2-DEC06-LIBRARY-CONTRACT-COMPATIBILITY", () => {
    const sha256Text = (text: string) =>
      Sha256Schema.parse(
        `sha256:${createHash("sha256").update(text).digest("hex")}`,
      );
    const v1 = {
      version: 1,
      skills: [{ id: "research", name: "Research", markdown: "# Research" }],
      prompts: [{ id: "prompt", name: "Prompt", markdown: "# Prompt" }],
      assignments: [{
        kind: "CHANGE",
        stage: "R1",
        role: "STAGE",
        qa: false,
        promptId: "prompt",
        required: ["research"],
        conditional: [],
      }],
    };
    expect(AgentInstructionsConfigSchema.safeParse(v1).success).toBe(true);
    expect(() =>
      validateSkillSourceRecords(
        AgentInstructionsConfigSchema.parse(v1),
        readAgentSkillLibrary(),
        sha256Text,
      ),
    ).not.toThrow();
    // Strict v2 origin admits only {kind:LOCAL} or {kind:CURATED,sourceId};
    // extra fields, a missing sourceId and unknown top-level keys refuse.
    expect(
      AgentInstructionsConfigSchema.safeParse({
        ...v1,
        version: 2,
        skills: [{ ...v1.skills[0]!, origin: { kind: "CURATED" } }],
      }).success,
    ).toBe(false);
    expect(
      AgentInstructionsConfigSchema.safeParse({
        ...v1,
        version: 2,
        skills: [{ ...v1.skills[0]!, origin: { kind: "LOCAL", sourceId: "x" } }],
      }).success,
    ).toBe(false);
    expect(AgentInstructionsConfigSchema.safeParse({ ...v1, extra: true }).success).toBe(false);
  });
});

describe("agent instruction resolution (D05.1/D05.2)", () => {
  const config = parseAgentInstructionsConfig(readFileSync(resourcePath));
  const sha256Text = (text: string) => `sha256:${"0".repeat(64)}` as const;

  // One independently selectable case for every exact D05.7 assignment key.
  // Method identities and required placements come from the shipped D05.7
  // project-neutral resource; optional selectors exist only in explicit
  // per-Project settings, never a built-in source-repository default.
  const methodKeys = [
    ["CHANGE", "R1", "STAGE", false],
    ["CHANGE", "R2", "STAGE", false],
    ["CHANGE", "DESIGN", "STAGE", false],
    ["CHANGE", "PLAN", "STAGE", false],
    ["CHANGE", "R3", "STAGE", false],
    ["CHANGE", "EXECUTION", "BUILDER", false],
    ["CHANGE", "EXECUTION", "REVIEWER", false],
    ["CHANGE", "EXECUTION", "REMEDIATOR", false],
    ["CHANGE", "EXECUTION", "REVIEWER", true],
    ["CHANGE", "EXECUTION", "REMEDIATOR", true],
    ["DEFECT", "R1", "STAGE", false],
    ["DEFECT", "R2", "STAGE", false],
    ["DEFECT", "DESIGN", "STAGE", false],
    ["DEFECT", "PLAN", "STAGE", false],
    ["DEFECT", "R3", "STAGE", false],
    ["DEFECT", "EXECUTION", "BUILDER", false],
    ["DEFECT", "EXECUTION", "REVIEWER", false],
    ["DEFECT", "EXECUTION", "REMEDIATOR", false],
    ["DEFECT", "EXECUTION", "REVIEWER", true],
    ["DEFECT", "EXECUTION", "REMEDIATOR", true],
    ["INVESTIGATION", "R1", "STAGE", false],
    ["AUDIT", "R1", "STAGE", false],
  ] as const;
  for (const [kind, stage, role, qa] of methodKeys) {
    it(
      "U2-P08-METHOD-" +
        kind +
        "-" +
        stage +
        "-" +
        role +
        "-" +
        (qa ? "QA" : "ORDINARY"),
      () => {
        // D05.7 retains ten reviewed curated definitions, but only genuinely
        // required placements are shipped. The source-selection table qualifies
        // definitions; the seed table carries no implicit Project selectors.
        const design = readFileSync(designPath, "utf8");
        const section = design.slice(
          design.indexOf("#### D05.7 — Governed library and initial defaults"),
        );
        const seedStart = section.indexOf(
          "**Seed disposition — project-neutral initial methods.**",
        );
        const seedEnd = section.indexOf(
          "**Competency coverage and residual source disposition.**",
        );
        expect(seedStart).toBeGreaterThanOrEqual(0);
        expect(seedEnd).toBeGreaterThan(seedStart);
        const reviewedSources = section.slice(0, seedStart);
        const seed = section.slice(seedStart, seedEnd);
        expect(seed).toContain("zero conditional selectors");
        expect(seed).not.toContain("Conditional additions");
        for (const name of [
          "adversarial-tester",
          "agent-safety-audit",
          "bug-triage",
          "grill-me",
          "legacy-testing",
          "model-check-design",
          "mutation-testing",
          "pr-tour",
          "property-testing",
          "write-great-skill",
        ])
          expect(reviewedSources).toContain(name);
        const authority = config;
        const key = { kind, stage, role, qa };
        const assignment = authority.assignments.find(
          (a) =>
            a.kind === kind &&
            a.stage === stage &&
            a.role === role &&
            a.qa === qa,
        );
        if (assignment === undefined)
          throw Error("missing governing assignment " + JSON.stringify(key));
        expect(findAssignment(config, key)).toEqual(assignment);
        const sha256Text = (text: string) =>
          Sha256Schema.parse(
            "sha256:" + createHash("sha256").update(text, "utf8").digest("hex"),
          );
        const prompt = authority.prompts.find(
          (p) => p.id === assignment.promptId,
        );
        if (prompt === undefined) throw Error("missing governing prompt");
        const inputs = [
          { projectId: "registered-alpha", concernIds: [] },
          { projectId: "registered-beta", concernIds: ["foundation", "ui", "verification"] },
        ];
        for (const input of inputs) {
          const method = resolveInstructionMethod({
            config,
            ...key,
            ...input,
            sha256Text,
            configuredDefault: testDefaultModel,
          });
          const matching = assignment.conditional.filter(
            (c) =>
              c.projectId === input.projectId &&
              input.concernIds.includes(c.concernId),
          );
          const conditional = [...new Set(matching.map((c) => c.skillId))]
            .sort()
            .filter((id) => !assignment.required.includes(id));
          const ids = [...assignment.required, ...conditional];
          const expected = ids.map((id) => {
            const skill = authority.skills.find((s) => s.id === id);
            if (skill === undefined)
              throw Error("missing governing skill " + id);
            const required = assignment.required.includes(id);
            const selector = matching.find((c) => c.skillId === id);
            if (!required && selector === undefined)
              throw Error("missing governing selector " + id);
            return {
              id,
              markdown: skill.markdown,
              sha256: sha256Text(skill.markdown),
              ...("origin" in skill && skill.origin !== undefined
                ? { origin: skill.origin }
                : {}),
              selection: required ? "REQUIRED" : "CONDITIONAL",
              matches: required
                ? []
                : [
                    {
                      projectId: selector!.projectId,
                      concernId: selector!.concernId,
                    },
                  ],
            };
          });
          expect(method).toEqual({
            ...key,
            model: testDefaultModel,
            modelOrigin: "INHERITED",
            prompt: {
              id: prompt.id,
              markdown: prompt.markdown,
              sha256: sha256Text(prompt.markdown),
            },
            skills: expected,
          });
          const rendered = renderInstructionMethod(method);
          expect(rendered).toBe(
            [
              "## Selected workflow method (editable methodology, not canonical authority)",
              "Step prompt [" + prompt.id + "]:",
              prompt.markdown.trimEnd(),
              ...expected.flatMap((skill) => [
                "Discipline skill [" +
                  skill.id +
                  "] (" +
                  skill.selection.toLowerCase() +
                  "):",
                skill.markdown.trimEnd(),
              ]),
            ].join("\n") + "\n",
          );
        }
      },
    );
  }

  it("round-trips the shipped configuration deterministically", () => {
    expect(
      parseAgentInstructionsConfig(
        new TextEncoder().encode(serializeAgentInstructionsConfig(config)),
      ),
    ).toEqual(config);
  });

  it("rejects malformed, incomplete and non-UTF8 documents", () => {
    expect(() =>
      parseAgentInstructionsConfig(new TextEncoder().encode("{}")),
    ).toThrow();
    expect(() =>
      parseAgentInstructionsConfig(new Uint8Array([0xff, 0xfe, 0xfd])),
    ).toThrow();
    const broken = {
      ...config,
      assignments: config.assignments.map((a, i) =>
        i === 0 ? { ...a, promptId: "missing" } : a,
      ),
    };
    expect(() => AgentInstructionsConfigSchemaParse(broken)).toThrow();
  });

  it("never selects a specialist from packaged defaults for any project or concern name", () => {
    for (const projectId of ["registered-alpha", "registered-beta", "order"]) {
      const method = resolveInstructionMethod({
        config,
        kind: "CHANGE",
        stage: "EXECUTION",
        role: "BUILDER",
        qa: false,
        projectId,
        concernIds: ["ui", "core", "foundation", "verification"],
        sha256Text,
        configuredDefault: testDefaultModel,
      });
      expect(method.skills.map((skill) => skill.id)).toEqual(["engineering"]);
      expect(method.skills[0]?.selection).toBe("REQUIRED");
      expect(method.skills[0]?.matches).toEqual([]);
    }
  });

  it("selects specialists only for an exact explicitly configured project/concern reference", () => {
    const selected = AgentInstructionsConfigSchema.parse({
      ...config,
      assignments: config.assignments.map((assignment) =>
        assignment.kind === "CHANGE" &&
        assignment.stage === "EXECUTION" &&
        assignment.role === "BUILDER" &&
        !assignment.qa
          ? {
              ...assignment,
              conditional: [
                { skillId: "ui-engineering", projectId: "registered-alpha", concernId: "ui" },
                { skillId: "moka/model-check-design", projectId: "registered-beta", concernId: "core" },
                { skillId: "engineering", projectId: "registered-alpha", concernId: "ui" },
              ],
            }
          : assignment,
      ),
    });
    const resolve = (projectId: string, concernIds: string[]) =>
      resolveInstructionMethod({
        config: selected,
        kind: "CHANGE",
        stage: "EXECUTION",
        role: "BUILDER",
        qa: false,
        projectId,
        concernIds,
        sha256Text,
        configuredDefault: testDefaultModel,
      });
    expect(resolve("registered-alpha", ["ui"]).skills.map((skill) => skill.id)).toEqual([
      "engineering",
      "ui-engineering",
    ]);
    expect(resolve("registered-beta", ["core"]).skills.map((skill) => skill.id)).toEqual([
      "engineering",
      "moka/model-check-design",
    ]);
    expect(resolve("registered-alpha", ["core"]).skills.map((skill) => skill.id)).toEqual(["engineering"]);
    expect(resolve("registered-beta", ["ui"]).skills.map((skill) => skill.id)).toEqual(["engineering"]);
    expect(resolve("unregistered-project", ["ui", "core"]).skills.map((skill) => skill.id)).toEqual(["engineering"]);
    expect(resolve("order", ["ui", "core"]).skills.map((skill) => skill.id)).toEqual(["engineering"]);
    expect(resolve("registered-alpha", ["ui"]).skills.find((skill) => skill.id === "engineering")?.selection).toBe("REQUIRED");
  });

  it("never duplicates an explicitly required skill even with matching conditional references", () => {
    const selected = AgentInstructionsConfigSchema.parse({
      ...config,
      assignments: config.assignments.map((assignment) =>
        assignment.kind === "AUDIT" && assignment.stage === "R1"
          ? {
              ...assignment,
              conditional: [
                { skillId: "qc", projectId: "registered-alpha", concernId: "verification" },
                { skillId: "moka/mutation-testing", projectId: "registered-alpha", concernId: "verification" },
              ],
            }
          : assignment,
      ),
    });
    const method = resolveInstructionMethod({
      config: selected,
      kind: "AUDIT",
      stage: "R1",
      role: "STAGE",
      qa: false,
      projectId: "registered-alpha",
      concernIds: ["verification"],
      sha256Text,
      configuredDefault: testDefaultModel,
    });
    expect(method.skills.map((skill) => skill.id)).toEqual([
      "research",
      "qc",
      "moka/adversarial-tester",
      "moka/mutation-testing",
    ]);
    expect(method.skills.find((skill) => skill.id === "qc")?.selection).toBe("REQUIRED");
  });

  it("rejects missing assignment and renders labelled non-authority method text", () => {
    expect(
      findAssignment(config, {
        kind: "CHANGE",
        stage: "R1" as never,
        role: "BUILDER",
        qa: false,
      }),
    ).toBeNull();
    const method = resolveInstructionMethod({
      config,
      kind: "AUDIT",
      stage: "R1",
      role: "STAGE",
      qa: false,
      projectId: "registered-alpha",
      concernIds: [],
      sha256Text,
      configuredDefault: testDefaultModel,
    });
    const rendered = renderInstructionMethod(method);
    expect(rendered).toContain("not canonical authority");
    expect(rendered).toContain("[audit-r1]");
    expect(rendered).toContain("[research]");
  });
});

function AgentInstructionsConfigSchemaParse(value: unknown) {
  return parseAgentInstructionsConfig(
    new TextEncoder().encode(JSON.stringify(value)),
  );
}

const parsedConfig = parseAgentInstructionsConfig(readFileSync(resourcePath));
const testSha256Text = (_text: string) => `sha256:${"0".repeat(64)}` as const;
const testDefaultModel = {
  providerID: "simulation",
  id: "order-sim-model",
} as const;

describe("immutable method binding contracts (D05.3a)", () => {
  const methods = resolveTaskInstructionMethods({
    config: parsedConfig,
    kind: "CHANGE",
    projectId: "registered-alpha",
    concernIds: ["ui"],
    sha256Text: testSha256Text,
    configuredDefault: testDefaultModel,
  });

  it("binds all five ordinary and linked-QA role variants", () => {
    expect(methods).toHaveLength(5);
    expect(methods.map((m) => `${m.role}/${m.qa ? "QA" : "ORDINARY"}`)).toEqual(
      [
        "BUILDER/ORDINARY",
        "REVIEWER/ORDINARY",
        "REMEDIATOR/ORDINARY",
        "REVIEWER/QA",
        "REMEDIATOR/QA",
      ],
    );
    for (const method of methods) {
      expect(method.stage).toBe("EXECUTION");
      expect(method.kind).toBe("CHANGE");
    }
  });

  it("selects the exact retained variant and fails closed on an absent one", () => {
    expect(
      findBoundInstructionMethod(methods, {
        kind: "CHANGE",
        stage: "EXECUTION",
        role: "REVIEWER",
        qa: true,
      }),
    ).toBe(methods[3]);
    expect(() =>
      findBoundInstructionMethod(methods, {
        kind: "CHANGE",
        stage: "EXECUTION",
        role: "STAGE",
        qa: false,
      }),
    ).toThrow();
  });

  it("enforces the strict root binding, reference and transport evidence schemas", () => {
    const bound = InstructionBindingSchema.parse({
      version: 1,
      workItemId: "work_11111111-1111-4111-8111-111111111111",
      approvalId: null,
      executionTaskId: null,
      runId: "run_11111111-1111-4111-8111-111111111111",
      baselineCommit: "a".repeat(40),
      configurationSha256: `sha256:${"a".repeat(64)}`,
      origin: "NEW_STAGE",
      legacyPredecessorRunId: null,
      legacyTriggerEventId: null,
      methods: [
        {
          ...resolveInstructionMethod({
            config: parsedConfig,
            kind: "CHANGE",
            stage: "R1",
            role: "STAGE",
            qa: false,
            projectId: "registered-alpha",
            concernIds: [],
            sha256Text: testSha256Text,
            configuredDefault: testDefaultModel,
          }),
          model: testDefaultModel,
          modelOrigin: "INHERITED",
        },
      ],
    });
    expect(bound.origin).toBe("NEW_STAGE");
    expect(
      InstructionBindingSchema.parse({ ...bound, version: 2 }).version,
    ).toBe(2);
    expect(() =>
      InstructionBindingSchema.parse({ ...bound, version: 3 }),
    ).toThrow();
    const legacyMethods = bound.methods.map(
      ({ model, modelOrigin, ...method }) => method,
    );
    const legacy = { ...bound, version: 1, methods: legacyMethods };
    expect(InstructionBindingSchema.parse(legacy)).toEqual(legacy);
    expect(() =>
      InstructionBindingSchema.parse({ ...legacy, version: 2 }),
    ).toThrow();
    expect(() =>
      InstructionBindingSchema.parse({
        ...legacy,
        methods: legacyMethods.map((method) => ({
          ...method,
          model: testDefaultModel,
        })),
      }),
    ).toThrow();
    expect(() =>
      InstructionBindingSchema.parse({
        ...legacy,
        methods: [...legacyMethods, ...bound.methods],
      }),
    ).toThrow();
    expect(() =>
      InstructionBindingSchema.parse({ ...bound, extra: true }),
    ).toThrow();
    expect(() =>
      InstructionBindingReferenceSchema.parse({ ...bound }),
    ).toThrow();

    const requestRef = {
      relativePath: "provider/prompt/request.txt",
      sha256: `sha256:${"b".repeat(64)}`,
      mediaType: "text/plain; charset=utf-8",
    };
    const prepared = ProviderPreparedRequestSchema.parse({
      version: 1,
      runId: bound.runId,
      triggeringRunEventId: "event_11111111-1111-4111-8111-111111111111",
      providerSessionId: "session-1",
      promptId: "prompt-1",
      kind: "FORMAT_REPAIR",
      rootRunId: bound.runId,
      bindingSha256: bound.configurationSha256,
      model: testDefaultModel,
      modelOrigin: "INHERITED",
      request: requestRef,
    });
    expect(prepared.kind).toBe("FORMAT_REPAIR");
    expect(() =>
      ProviderSubmissionSchema.parse({
        version: 1,
        runId: bound.runId,
        promptId: "prompt-1",
        status: "UNCONFIRMED",
        preparedSha256: requestRef.sha256,
        model: testDefaultModel,
        modelOrigin: "INHERITED",
      }),
    ).not.toThrow();
    expect(() =>
      ProviderSubmissionSchema.parse({
        version: 1,
        runId: bound.runId,
        promptId: "prompt-1",
        status: "CONFIRMED_BUT_NOT_SENT",
        preparedSha256: requestRef.sha256,
      }),
    ).toThrow();
  });
});

describe("effective instruction model selection (D06.1/D06.2)", () => {
  const builderKey = {
    kind: "CHANGE",
    stage: "EXECUTION",
    role: "BUILDER",
    qa: false,
  } as const;
  const assignedModel = {
    providerID: "opencode",
    id: "assignment-only-model",
  } as const;
  const centralizedDefault = {
    providerID: "opencode",
    id: "glm-5.3-flash-free",
  } as const;

  const entry = (
    key: Readonly<{ kind: string; stage: string; role: string; qa: boolean }>,
    model: unknown = assignedModel,
  ) => ({ ...key, model });

  const withSelection = (entries: readonly unknown[]) =>
    AgentInstructionsConfigSchemaParse({
      ...parsedConfig,
      modelSelection: { assignmentModels: entries },
    });

  it("lets an exact per-assignment model win over the centralized default", () => {
    const config = withSelection([entry(builderKey)]);
    const resolved = resolveEffectiveInstructionModel(
      config,
      builderKey,
      centralizedDefault,
    );
    expect(resolved.model).toEqual(assignedModel);
    expect(resolved.origin).toBe("ASSIGNMENT");
  });

  it("inherits the centralized default when no assignment entry matches the key", () => {
    const unrelatedKey = {
      kind: "AUDIT",
      stage: "R1",
      role: "STAGE",
      qa: false,
    } as const;
    const config = withSelection([entry(unrelatedKey, assignedModel)]);
    const resolved = resolveEffectiveInstructionModel(
      config,
      builderKey,
      centralizedDefault,
    );
    expect(resolved.model).toEqual(centralizedDefault);
    expect(resolved.origin).toBe("INHERITED");
    expect(
      resolveEffectiveInstructionModel(
        parsedConfig,
        builderKey,
        centralizedDefault,
      ),
    ).toEqual(resolved);
  });

  it("fails closed when neither an exact entry nor a centralized default exists", () => {
    expect(() =>
      resolveEffectiveInstructionModel(parsedConfig, builderKey, null),
    ).toThrow();
    const unrelated = withSelection([
      entry({ kind: "AUDIT", stage: "R1", role: "STAGE", qa: false }),
    ]);
    expect(() =>
      resolveEffectiveInstructionModel(unrelated, builderKey, null),
    ).toThrow();
  });

  it("rejects unknown and mismatched assignment keys in modelSelection", () => {
    // Valid enum values that are not one of the 22 shipped D05.7 assignment keys.
    expect(() =>
      withSelection([
        entry({
          kind: "AUDIT",
          stage: "EXECUTION",
          role: "BUILDER",
          qa: false,
        }),
      ]),
    ).toThrow();
    // Same kind/stage/role as a shipped key, but the wrong qa flag.
    expect(() =>
      withSelection([
        entry({
          kind: "CHANGE",
          stage: "EXECUTION",
          role: "BUILDER",
          qa: true,
        }),
      ]),
    ).toThrow();
  });

  it("rejects duplicate keys and strict unknown fields in modelSelection", () => {
    expect(() =>
      withSelection([entry(builderKey), entry(builderKey)]),
    ).toThrow();
    expect(() =>
      AgentInstructionsConfigSchemaParse({
        ...parsedConfig,
        modelSelection: {
          assignmentModels: [{ ...entry(builderKey), extra: true }],
        },
      }),
    ).toThrow();
    expect(() =>
      AgentInstructionsConfigSchemaParse({
        ...parsedConfig,
        modelSelection: { assignmentModels: [entry(builderKey)], extra: true },
      }),
    ).toThrow();
    expect(() =>
      AgentInstructionsConfigSchemaParse({
        ...parsedConfig,
        modelSelection: {
          assignmentModels: [
            entry(builderKey, { ...assignedModel, extra: true }),
          ],
        },
      }),
    ).toThrow();
    expect(() =>
      AgentInstructionsConfigSchemaParse({
        ...parsedConfig,
        extraTopLevel: true,
      }),
    ).toThrow();
  });

  it("parses the shipped D05.7 bytes without modelSelection and keeps the byte-exact inventory", () => {
    const shipped = parseAgentInstructionsConfig(new TextEncoder().encode(raw));
    expect(Object.hasOwn(shipped, "modelSelection")).toBe(false);
    expect(shipped.skills).toHaveLength(22);
    expect(shipped.prompts).toHaveLength(13);
    expect(shipped.assignments).toHaveLength(22);
    expect(
      resolveEffectiveInstructionModel(shipped, builderKey, centralizedDefault),
    ).toEqual({
      model: centralizedDefault,
      origin: "INHERITED",
    });
  });
});

describe("S-01 strict Project-scoped v5/v3 configuration (P6 §35.12)", () => {
  const sha256Text = (text: string) =>
    Sha256Schema.parse(`sha256:${createHash("sha256").update(text, "utf8").digest("hex")}`);
  const rootAlpha = "/srv/order-alpha";
  const rootBeta = "/srv/order-beta";
  const builderKey = {
    kind: "CHANGE",
    stage: "EXECUTION",
    role: "BUILDER",
    qa: false,
  } as const;
  const builderAssignment = config.assignments.find(
    (assignment) =>
      assignment.kind === builderKey.kind &&
      assignment.stage === builderKey.stage &&
      assignment.role === builderKey.role &&
      assignment.qa === builderKey.qa,
  )!;
  const v3From = (projectSettings: readonly unknown[]) =>
    AgentInstructionsConfigV3Schema.parse({
      version: 3,
      skills: config.skills,
      prompts: config.prompts,
      assignments: config.assignments,
      projectSettings,
    });
  const alphaModel = { providerID: "opencode", id: "alpha-assignment-model" } as const;
  const betaModel = { providerID: "opencode", id: "beta-default-model" } as const;

  it("S-01 strict v5 has no global model/referenceRoots and keeps unique exact roots and Project fences", () => {
    const v5 = OrderConfigV5Schema.parse({
      version: 5,
      repositoryRoots: [rootAlpha, rootBeta],
      projectReferences: [
        { projectId: "alpha", repositoryRoot: rootAlpha, referenceRoots: ["/refs/alpha"] },
        { projectId: "beta", repositoryRoot: rootBeta, referenceRoots: [] },
      ],
    });
    expect(v5.projectReferences).toHaveLength(2);
    expect(() => OrderConfigV5Schema.parse({ ...v5, model: betaModel })).toThrow();
    expect(() => OrderConfigV5Schema.parse({ ...v5, referenceRoots: ["/refs/global"] })).toThrow();
    expect(() =>
      OrderConfigV5Schema.parse({
        ...v5,
        projectReferences: [...v5.projectReferences, v5.projectReferences[0]!],
      }),
    ).toThrow(/unique by projectId/);
    expect(() => OrderConfigV5Schema.parse({ ...v5, repositoryRoots: [rootAlpha, rootAlpha] })).toThrow();
    // A historical v4 global model never parses as productive v5.
    expect(
      OrderConfigV5Schema.safeParse({
        version: 4,
        model: betaModel,
        repositoryRoots: [rootAlpha],
        referenceRoots: [],
      }).success,
    ).toBe(false);
  });

  it("S-01 read-only historical branches accept v1-v4 bytes without rewriting them", () => {
    expect(
      HistoricalOrderConfigSchema.safeParse({
        version: 4,
        model: null,
        repositoryRoots: [],
        referenceRoots: [],
      }).success,
    ).toBe(true);
    expect(
      HistoricalOrderConfigSchema.safeParse({
        version: 3,
        model: betaModel,
        repositoryRoots: [rootAlpha],
        referenceRoots: [],
      }).success,
    ).toBe(true);
    expect(
      HistoricalOrderConfigSchema.safeParse({
        version: 1,
        model: betaModel,
        repositoryRoots: [rootAlpha],
        referenceRoots: [],
      }).success,
    ).toBe(true);
    expect(
      HistoricalOrderConfigSchema.safeParse({
        version: 5,
        repositoryRoots: [],
        projectReferences: [],
      }).success,
    ).toBe(false);
    // The shipped v1/v2 document still parses byte-identically through the legacy parser.
    expect(AgentInstructionsConfigSchema.safeParse(JSON.parse(raw)).success).toBe(true);
    expect(parseAgentInstructionsConfig(new TextEncoder().encode(raw)).version).toBe(2);
  });

  it("S-01 strict v3 enforces Project uniqueness, admitted keys and exact same-Project conditionals", () => {
    const row = {
      projectId: "alpha",
      repositoryRoot: rootAlpha,
      defaultModel: betaModel,
      assignmentOverrides: [],
      assignmentModels: [{ ...builderKey, model: alphaModel }],
      promptOverrides: [],
      skillOverrides: [],
    };
    const valid = v3From([row]);
    expect(valid.projectSettings).toHaveLength(1);
    expect(parseProjectAgentInstructionsConfig(new TextEncoder().encode(JSON.stringify(valid)))).toEqual(valid);
    expect(() => v3From([row, row])).toThrow(/duplicate projectSettings projectId/);
    expect(() =>
      v3From([{ ...row, assignmentModels: [{ ...builderKey, model: alphaModel }, { ...builderKey, model: alphaModel }] }]),
    ).toThrow(/duplicate project assignment model key/);
    expect(() =>
      v3From([{ ...row, assignmentOverrides: [builderAssignment, builderAssignment] }]),
    ).toThrow(/duplicate project assignment override key/);
    expect(() =>
      v3From([
        {
          ...row,
          assignmentOverrides: [
            {
              ...builderAssignment,
              conditional: [{ skillId: "ui-engineering", projectId: "beta", concernId: "ui" }],
            },
          ],
        },
      ]),
    ).toThrow(/enclosing Project/);
    expect(() => v3From([{ ...row, extra: true }])).toThrow();
    // Project-only pair and manifest-concern triple are both admitted in v3.
    const pairAndTriple = v3From([
      {
        ...row,
        assignmentOverrides: [
          {
            ...builderAssignment,
            conditional: [
              { skillId: "ui-engineering", projectId: "alpha" },
              { skillId: "qc", projectId: "alpha", concernId: "ui" },
            ],
          },
        ],
      },
    ]);
    expect(pairAndTriple.projectSettings[0]!.assignmentOverrides[0]!.conditional).toHaveLength(2);
  });

  it("S-01 one selector keeps the exact root fence, null-vs-empty concerns and required-first dedup", () => {
    const v3 = v3From([
      {
        projectId: "alpha",
        repositoryRoot: rootAlpha,
        defaultModel: betaModel,
        assignmentOverrides: [
          {
            ...builderAssignment,
            conditional: [
              { skillId: "qc", projectId: "alpha", concernId: "ui" },
              { skillId: "engineering", projectId: "alpha", concernId: "ui" },
              { skillId: "ui-engineering", projectId: "alpha" },
            ],
          },
        ],
        assignmentModels: [{ ...builderKey, model: alphaModel }],
        promptOverrides: [],
        skillOverrides: [],
      },
    ]);
    const base = {
      config: v3,
      projectId: "alpha",
      kind: builderKey.kind,
      stage: builderKey.stage,
      role: builderKey.role,
      qa: builderKey.qa,
      configuredDefault: null,
      sha256Text,
    } as const;
    const noConcerns = selectProjectEffectiveMethod({ ...base, repositoryRoot: rootAlpha, concernIds: null });
    const emptyConcerns = selectProjectEffectiveMethod({ ...base, repositoryRoot: rootAlpha, concernIds: [] });
    const withConcerns = selectProjectEffectiveMethod({
      ...base,
      repositoryRoot: rootAlpha,
      concernIds: ["ui"],
    });
    expect(noConcerns.concerns).toBeNull();
    expect(emptyConcerns.concerns).toEqual([]);
    expect(withConcerns.concerns).toEqual(["ui"]);
    const ids = (method: typeof noConcerns.method) => method.skills.map((skill) => skill.id);
    // Project-wide pair matches even with no concern context; triple needs an admitted concern.
    expect(ids(noConcerns.method)).toEqual(["engineering", "ui-engineering"]);
    expect(ids(emptyConcerns.method)).toEqual(["engineering", "ui-engineering"]);
    expect(ids(withConcerns.method)).toEqual(["engineering", "qc", "ui-engineering"]);
    // Required-first dedup keeps one engineering entry even when a triple also names it.
    expect(ids(withConcerns.method).filter((id) => id === "engineering")).toHaveLength(1);
    expect(withConcerns.method.skills[0]!.selection).toBe("REQUIRED");
    // Assignment model wins over this Project's own default; no foreign/global fallback.
    expect(withConcerns.modelOrigin).toBe("PROJECT_ASSIGNMENT");
    expect(withConcerns.method.model).toEqual(alphaModel);
    // Settings preview consumes the same pure selector, not a second matcher.
    expect(previewProjectEffectiveMethod({ ...base, repositoryRoot: rootAlpha, concernIds: ["ui"] })).toEqual({
      projectId: "alpha",
      repositoryRoot: rootAlpha,
      concerns: ["ui"],
      model: withConcerns.method.model,
      modelOrigin: withConcerns.modelOrigin,
      prompt: withConcerns.method.prompt,
      skills: withConcerns.method.skills,
    });
    // Exact root fence: the same ProjectId at a different root is refused.
    expect(() => selectProjectEffectiveMethod({ ...base, repositoryRoot: rootBeta, concernIds: ["ui"] })).toThrow(
      /identity fence/,
    );
    expect(() => exactProjectSettings(v3, "alpha", rootBeta)).toThrow(/identity fence/);
    expect(() => exactProjectSettings(v3, "alpha", null)).toThrow(/identity fence/);
    expect(exactProjectSettings(v3, "unregistered", rootAlpha)).toBeNull();
    expect(projectConditionalIsAdmitted({ skillId: "ui-engineering", projectId: "alpha" }, {
      projectId: "alpha",
      concerns: null,
    })).toBe(true);
    expect(projectConditionalIsAdmitted({ skillId: "qc", projectId: "alpha", concernId: "ui" }, {
      projectId: "alpha",
      concerns: null,
    })).toBe(false);
  });

  it("S-01 missing selection fails locally and readiness/provenance stay Project-fenced", () => {
    const unconfigured = v3From([
      {
        projectId: "alpha",
        repositoryRoot: rootAlpha,
        defaultModel: null,
        assignmentOverrides: [],
        assignmentModels: [],
        promptOverrides: [],
        skillOverrides: [],
      },
    ]);
    const base = {
      config: unconfigured,
      projectId: "alpha",
      repositoryRoot: rootAlpha,
      kind: builderKey.kind,
      stage: builderKey.stage,
      role: builderKey.role,
      qa: builderKey.qa,
      concernIds: [],
      configuredDefault: betaModel,
      sha256Text,
    } as const;
    // A v4/global default is never a productive fallback for a v3 Project.
    expect(() => selectProjectEffectiveMethod(base)).toThrow(/missing Project instruction model/);
    const readiness = projectModelReadiness({ config: unconfigured, projectId: "alpha", repositoryRoot: rootAlpha });
    expect(ProjectModelReadinessSchema.safeParse(readiness).success).toBe(true);
    expect(readiness.configuredDefault).toBeNull();
    expect(readiness.missing.some((entry) => entry.role === "BUILDER" && entry.qa === false)).toBe(true);

    const configured = v3From([
      {
        projectId: "alpha",
        repositoryRoot: rootAlpha,
        defaultModel: betaModel,
        assignmentOverrides: [],
        assignmentModels: [],
        promptOverrides: [],
        skillOverrides: [],
      },
    ]);
    const selected = selectProjectEffectiveMethod({ ...base, config: configured });
    expect(selected.modelOrigin).toBe("PROJECT_DEFAULT");
    const provenance = runInstructionProvenance({
      runId: "run_11111111-1111-4111-8111-111111111111",
      configurationSha256: sha256Text("config-bytes"),
      selected,
    });
    expect(RunInstructionProvenanceSchema.safeParse(provenance).success).toBe(true);
    expect(provenance.origin).toBe("PROJECT_DEFAULT");
    expect(provenance.projectId).toBe("alpha");
    expect(provenance.repositoryRoot).toBe(rootAlpha);
    const binding = InstructionBindingV3Schema.parse({
      version: 3,
      workItemId: "work_11111111-1111-4111-8111-111111111111",
      approvalId: null,
      executionTaskId: null,
      runId: "run_11111111-1111-4111-8111-111111111111",
      baselineCommit: "a".repeat(40),
      configurationSha256: sha256Text("config-bytes"),
      projectId: "alpha",
      repositoryRoot: rootAlpha,
      origin: "NEW_STAGE",
      methods: [
        {
          ...selected.method,
          projectId: "alpha",
          repositoryRoot: rootAlpha,
          concerns: [],
          model: selected.method.model!,
          modelOrigin: "PROJECT_DEFAULT",
        },
      ],
    });
    expect(binding.methods).toHaveLength(1);
    expect(
      InstructionBindingV3Schema.safeParse({ ...binding, methods: [{ ...binding.methods[0]!, projectId: "beta" }] })
        .success,
    ).toBe(false);
    expect(
      InstructionBindingReferenceV3Schema.safeParse({
        version: 3,
        runId: binding.runId,
        workItemId: binding.workItemId,
        projectId: "alpha",
        repositoryRoot: rootAlpha,
        binding: { relativePath: "provider/binding.json", sha256: sha256Text("binding"), mediaType: "application/json" },
        ...builderKey,
        model: betaModel,
        modelOrigin: "PROJECT_DEFAULT",
      }).success,
    ).toBe(true);
  });

  it("S-UAT-02 shared skill identity preserves other Project method bytes", () => {
    const sharedSkillId = "engineering";
    const overrideMarkdown = "# Project A engineering override\n\nOnly alpha uses this methodology.";
    const overridePrompt = "# Project A step prompt override\n\nOnly alpha uses this step text.";
    const v3 = v3From([
      {
        projectId: "alpha",
        repositoryRoot: rootAlpha,
        defaultModel: { providerID: "opencode", id: "alpha-default-model" },
        assignmentOverrides: [],
        assignmentModels: [{ ...builderKey, model: alphaModel }],
        promptOverrides: [{ id: builderAssignment.promptId, markdown: overridePrompt }],
        skillOverrides: [{ id: sharedSkillId, markdown: overrideMarkdown }],
      },
      {
        projectId: "beta",
        repositoryRoot: rootBeta,
        defaultModel: betaModel,
        assignmentOverrides: [],
        assignmentModels: [],
        promptOverrides: [],
        skillOverrides: [],
      },
    ]);
    const resolveFor = (projectId: string, repositoryRoot: string) =>
      selectProjectEffectiveMethod({
        config: v3,
        projectId,
        repositoryRoot,
        kind: builderKey.kind,
        stage: builderKey.stage,
        role: builderKey.role,
        qa: builderKey.qa,
        concernIds: [],
        configuredDefault: null,
        sha256Text,
      });
    const alpha = resolveFor("alpha", rootAlpha);
    const beta = resolveFor("beta", rootBeta);
    const sharedDefinition = v3.skills.find((skill) => skill.id === sharedSkillId)!;
    const shippedSkill = config.skills.find((skill) => skill.id === sharedSkillId)!;
    const shippedPrompt = config.prompts.find((prompt) => prompt.id === builderAssignment.promptId)!;

    // The shared skill definition is not rewritten when one Project overrides it.
    expect(sharedDefinition.markdown).toBe(shippedSkill.markdown);
    expect(sharedDefinition.markdown).not.toBe(overrideMarkdown);
    // Alpha sees only its own override bytes; beta keeps the shared shipped bytes.
    expect(alpha.method.skills.find((skill) => skill.id === sharedSkillId)!.markdown).toBe(overrideMarkdown);
    expect(alpha.method.prompt.markdown).toBe(overridePrompt);
    expect(beta.method.skills.find((skill) => skill.id === sharedSkillId)!.markdown).toBe(shippedSkill.markdown);
    expect(beta.method.prompt.markdown).toBe(shippedPrompt.markdown);
    // Each Project binds its own model and nothing leaks across roots.
    expect(alpha.method.model).toEqual(alphaModel);
    expect(alpha.modelOrigin).toBe("PROJECT_ASSIGNMENT");
    expect(beta.method.model).toEqual(betaModel);
    expect(beta.modelOrigin).toBe("PROJECT_DEFAULT");
    // Repeatable and independent of resolution order.
    expect(resolveFor("alpha", rootAlpha)).toEqual(alpha);
    expect(resolveFor("beta", rootBeta)).toEqual(beta);
  });
});
