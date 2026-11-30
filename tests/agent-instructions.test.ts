import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import {
  parseAgentInstructionsConfig,
  serializeAgentInstructionsConfig,
  findAssignment,
  resolveInstructionMethod,
  renderInstructionMethod,
} from "../src/core/agent-instructions.ts";

const resourcePath = new URL("../resources/agent-instructions.json", import.meta.url);
const raw = readFileSync(resourcePath, "utf8");
const designPath = new URL("../docs/order/work-items/work_1b6f557c-689e-4f51-9b20-7e9bbd7a3e05/solution-design.md", import.meta.url);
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
    expect(config.version).toBe(1);
    const design = readFileSync(designPath, "utf8");
    const section = design.slice(design.indexOf("#### D05.7 — Exact initial authored resource"));
    const payload = section.match(/```json\n([\s\S]*?)\n```/);
    expect(payload).not.toBeNull();
    expect(raw).toBe(payload![1] + "\n");
  });

  it("ships the exact fixed inventory", () => {
    expect(config.skills).toHaveLength(12);
    expect(config.prompts).toHaveLength(13);
    expect(config.assignments).toHaveLength(22);
    expect(new Set(config.skills.map(s => s.id)).size).toBe(12);
    expect(new Set(config.prompts.map(p => p.id)).size).toBe(13);
  });

  it("has unique assignment keys and nonempty method text", () => {
    const keys = config.assignments.map(a => `${a.kind}/${a.stage}/${a.role}/${a.qa}`);
    expect(new Set(keys).size).toBe(keys.length);
    for (const item of [...config.skills, ...config.prompts]) {
      expect(item.name.length).toBeGreaterThan(0);
      expect(item.markdown.trim().length).toBeGreaterThan(0);
      expect(item.markdown.includes("\0")).toBe(false);
    }
  });

  it("resolves every prompt and skill reference with unique conditional triples", () => {
    const skills = new Set(config.skills.map(s => s.id));
    const prompts = new Set(config.prompts.map(p => p.id));
    for (const a of config.assignments) {
      expect(prompts.has(a.promptId)).toBe(true);
      for (const id of a.required) expect(skills.has(id)).toBe(true);
      const triples = a.conditional.map(c => `${c.skillId}/${c.projectId}/${c.concernId}`);
      expect(new Set(triples).size).toBe(triples.length);
      for (const c of a.conditional) {
        expect(skills.has(c.skillId)).toBe(true);
        expect(c.projectId.length).toBeGreaterThan(0);
        expect(c.concernId.length).toBeGreaterThan(0);
      }
    }
  });
});

describe("agent instruction resolution (D05.1/D05.2)", () => {
  const config = parseAgentInstructionsConfig(readFileSync(resourcePath));
  const sha256Text = (text: string) => `sha256:${"0".repeat(64)}` as const;

  it("round-trips the shipped configuration deterministically", () => {
    expect(parseAgentInstructionsConfig(new TextEncoder().encode(serializeAgentInstructionsConfig(config)))).toEqual(config);
  });

  it("rejects malformed, incomplete and non-UTF8 documents", () => {
    expect(() => parseAgentInstructionsConfig(new TextEncoder().encode("{}"))).toThrow();
    expect(() => parseAgentInstructionsConfig(new Uint8Array([0xff, 0xfe, 0xfd]))).toThrow();
    const broken = { ...config, assignments: config.assignments.map((a, i) => i === 0 ? { ...a, promptId: "missing" } : a) };
    expect(() => AgentInstructionsConfigSchemaParse(broken)).toThrow();
  });

  it("selects required skills then deduplicated exact conditional matches", () => {
    const method = resolveInstructionMethod({
      config,
      kind: "CHANGE",
      stage: "EXECUTION",
      role: "BUILDER",
      qa: false,
      projectId: "order",
      concernIds: ["ui"],
      sha256Text,
    });
    expect(method.prompt.id).toBe("builder");
    const ids = method.skills.map((s) => s.id);
    expect(ids).toContain("engineering");
    expect(ids).toContain("ui-engineering");
    expect(new Set(ids).size).toBe(ids.length);
    expect(method.skills.find((s) => s.id === "engineering")?.selection).toBe("REQUIRED");
    expect(method.skills.find((s) => s.id === "ui-engineering")?.selection).toBe("CONDITIONAL");
  });

  it("omits unrelated concerns and never infers a mapping", () => {
    const method = resolveInstructionMethod({
      config,
      kind: "CHANGE",
      stage: "EXECUTION",
      role: "BUILDER",
      qa: false,
      projectId: "order",
      concernIds: ["core"],
      sha256Text,
    });
    expect(method.skills.map((s) => s.id)).toEqual(["engineering"]);
  });

  it("selects foundation methods for an exact Order execution concern", () => {
    const method = resolveInstructionMethod({
      config, kind: "CHANGE", stage: "EXECUTION", role: "BUILDER", qa: false,
      projectId: "order", concernIds: ["foundation"], sha256Text,
    });
    expect(method.skills.map(s => s.id)).toEqual(["engineering", "devops", "documentation"]);
  });

  it("selects verification QC for defect research but does not duplicate required audit QC", () => {
    const facts = { stage: "R1", role: "STAGE", qa: false, projectId: "order", concernIds: ["verification"], sha256Text } as const;
    expect(resolveInstructionMethod({ config, ...facts, kind: "DEFECT" }).skills.map(s => s.id)).toEqual(["research", "qc"]);
    expect(resolveInstructionMethod({ config, ...facts, kind: "AUDIT" }).skills.map(s => s.id)).toEqual(["research", "qc"]);
  });

  it("does not infer foundation methods for another project", () => {
    const method = resolveInstructionMethod({
      config, kind: "CHANGE", stage: "EXECUTION", role: "BUILDER", qa: false,
      projectId: "adopter", concernIds: ["foundation", "verification"], sha256Text,
    });
    expect(method.skills.map(s => s.id)).toEqual(["engineering"]);
  });

  it("rejects missing assignment and renders labelled non-authority method text", () => {
    expect(findAssignment(config, { kind: "CHANGE", stage: "R1" as never, role: "BUILDER", qa: false })).toBeNull();
    const method = resolveInstructionMethod({
      config, kind: "AUDIT", stage: "R1", role: "STAGE", qa: false,
      projectId: "order", concernIds: [], sha256Text,
    });
    const rendered = renderInstructionMethod(method);
    expect(rendered).toContain("not canonical authority");
    expect(rendered).toContain("[audit-r1]");
    expect(rendered).toContain("[research]");
  });
});

function AgentInstructionsConfigSchemaParse(value: unknown) {
  return parseAgentInstructionsConfig(new TextEncoder().encode(JSON.stringify(value)));
}
