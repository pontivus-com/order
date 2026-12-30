import { expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { convertLegacyStateForInstall } from "../src/installer/legacy-conversion.ts";
import { readAgentInstructionsState, readAgentSkillLibrary, writeAgentInstructionsExpected } from "../src/shell/agent-instructions-config.ts";
import { captureInstallerConfigSnapshot } from "../src/shell/config.ts";
import { sha256Text } from "../src/shell/runtime.ts";

const oldPrompt = "# Readiness review\n\nUse the exact current lifecycle package, task definitions and resolved authority to answer the mandatory R3 questions and emit the existing readiness verdict or exact return. Do not rewrite the package or infer readiness from a prior claim.\n";
const local = { id: "local/00000000-0000-4000-8000-000000000001", name: "Custom", markdown: "Local", origin: { kind: "LOCAL" as const } };
const settings = {
  projectId: "fixture", repositoryRoot: "/example", defaultModel: { providerID: "example", id: "model" },
  assignmentOverrides: [], assignmentModels: [], promptOverrides: [{ id: "r3", markdown: "Custom prompt" }],
  skillOverrides: [{ id: "planning", markdown: "Custom plan" }],
};

const prepare = async (stateRoot: string) => (await convertLegacyStateForInstall({
  stateRoot, publication: { snapshot: captureInstallerConfigSnapshot(stateRoot), onPublished() {} },
  projectManifestCreated() {}, writeStdout() {}, onIncompleteDatabaseInspection() {},
})).instructions;

const example = (root: string) => {
  const fresh = readAgentInstructionsState(root).configuration;
  const current = fresh.skills.find(s => s.id === "planning")!;
  const record = readAgentSkillLibrary().records.find(r => r.sourceId === "planning")!;
  expect(record.markdown).toBe(current.markdown);
  expect(record.sha256).toBe(sha256Text(current.markdown));
  const previous = current.markdown
    .replace(/In R3 apply the task checks.*/, "During independent readiness review use these checks to evaluate the existing package without editing it.")
    .replace(/In R3 explain each defect.*/, "At R3, report the specific defect and consequence without rewriting the package.");
  expect(sha256Text(previous)).toBe("sha256:f1b92522b63f04d9def7c27b85ee3eb6baeea439423374b216b0c40bed441b86");
  const expected = { ...fresh, skills: [...fresh.skills, local], projectSettings: [settings] };
  const prior = {
    ...expected,
    prompts: fresh.prompts.map(p => p.id === "r3" ? { ...p, markdown: oldPrompt } : p),
    skills: expected.skills.map(s => s.id === "planning" ? { ...s, markdown: previous } : s),
  };
  return { expected, prior, previous };
};

test("R3-INSTRUCTION-ADOPTION", async () => {
  const root = mkdtempSync(join(tmpdir(), "r3-adoption-")), path = join(root, "agent-instructions.json");
  try {
    const { expected, prior, previous } = example(root);
    const original = JSON.stringify(prior);
    writeFileSync(path, original, { mode: 0o600 });
    const update = (await prepare(root))!;
    expect(update.configuration).toEqual(expected);
    expect(update.expectedSha256).toBe(sha256Text(original));
    for (const conflict of [original.replace(JSON.stringify(oldPrompt), '"unknown"'),
      original.replace(JSON.stringify(previous), '"tampered"'), JSON.stringify({ ...prior, prompts: [...prior.prompts, prior.prompts[0]] })]) {
      writeFileSync(path, conflict);
      await expect(prepare(root)).rejects.toThrow();
      expect(writeAgentInstructionsExpected(root, update.expectedSha256, update.configuration)).toBeNull();
      expect(readFileSync(path, "utf8")).toBe(conflict);
    }
    writeFileSync(path, original);
    expect(writeAgentInstructionsExpected(root, update.expectedSha256, update.configuration)).not.toBeNull();
    expect(readAgentInstructionsState(root).configuration).toEqual(expected);
    expect(await prepare(root)).toBeNull();
  } finally { rmSync(root, { recursive: true, force: true }); }
});
