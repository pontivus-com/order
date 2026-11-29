import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { mandatoryTitle } from "./required-case-inventory.ts";

const roots: string[] = [];
afterEach(() => { for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true }); });
function git(cwd: string, ...argv: string[]): void {
  const result = spawnSync("git", argv, { cwd, encoding: "utf8" });
  if (result.status !== 0) throw new Error(result.stderr || String(result.error));
}
function fixture(): string {
  const root = mkdtempSync(join(tmpdir(), "order-certification-"));
  roots.push(root);
  const repo = join(root, "source");
  mkdirSync(repo);
  git(repo, "init", "-q");
  git(repo, "config", "user.name", "Order certification");
  git(repo, "config", "user.email", "certification@example.invalid");
  mkdirSync(join(repo, "nested"));
  writeFileSync(join(repo, "AGENTS.md"), "# Root authority\n");
  writeFileSync(join(repo, "nested", "AGENTS.md"), "# Nested authority\n");
  writeFileSync(join(repo, ".gitignore"), "/ignored-tree/\n");
  mkdirSync(join(repo, "ignored-tree"));
  writeFileSync(join(repo, "ignored-tree", "tracked.txt"), "tracked authority evidence\n");
  git(repo, "add", ".");
  git(repo, "add", "-f", "ignored-tree/tracked.txt");
  git(repo, "commit", "-qm", "certification baseline");
  return root;
}
function bun(code: string): unknown {
  const result = spawnSync("bun", ["--eval", code], {
    encoding: "utf8", cwd: process.cwd(), timeout: 30_000,
  });
  if (result.error || result.status !== 0) throw new Error(result.stderr || String(result.error));
  return JSON.parse(result.stdout.trim());
}
function workspaceObservation(root: string, body: string): unknown {
  return bun(
    "import { materializeStageInspectionWorkspace, resolveHeadCommit, enumerateAgentInstructions, readWorkingTreeFile } from './src/shell/repository.ts';\n" +
    "import { admitProductiveOpenCode, productiveInvocationFailureClassification, assertAgentInstructionsResolved } from './src/shell/opencode.ts';\n" +
    "import { sha256 } from './src/shell/runtime.ts';\n" +
    "import { existsSync, writeFileSync, readFileSync } from 'node:fs';\n" +
    "import { join } from 'node:path';\n" +
    "const root = " + JSON.stringify(root) + "; const source = join(root,'source');\n" +
    "const baseline = await resolveHeadCommit(source);\n" +
    "const ref = (workspace,path) => ({authorityLayer:'P1',repositoryPath:path,sha256:sha256(readWorkingTreeFile(workspace,path))});\n" +
    "const first = join(root,'first'); const firstHash = await materializeStageInspectionWorkspace(source,first,baseline);\n" +
    body,
  );
}
function sourceFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap(entry => {
    const path = join(directory, entry.name);
    return entry.isDirectory() ? sourceFiles(path) : /\.tsx?$/.test(entry.name) ? [path] : [];
  });
}
const read = (path: string) => readFileSync(path, "utf8");

describe(mandatoryTitle, () => {
  it("OC-03", () => {
    const root = fixture();
    const marker = join(root, "provider-started");
    const binary = join(root, "provider");
    writeFileSync(binary, "#!/bin/sh\n: > " + JSON.stringify(marker) + "\nexit 90\n", { mode: 0o700 });
    const outcome = workspaceObservation(root, [
      "let failure = null;",
      "try { await admitProductiveOpenCode(join(root,'state'),first,{providerID:'simulation',id:'model'},",
      "{...process.env,PONTIVUS_ORDER_OPENCODE_BIN:join(root,'provider')},'STAGE',null,[ref(first,'AGENTS.md')],[]); }",
      "catch(error) { failure = {classification:productiveInvocationFailureClassification(error),message:String(error)}; }",
      "console.log(JSON.stringify({failure,providerStarted:existsSync(join(root,'provider-started'))}));",
    ].join("\n"));
    expect(outcome).toEqual({ failure: {
      classification: "PRECONDITION_FAILED",
      message: expect.stringContaining("repository instruction is not resolved material P1 authority: nested/AGENTS.md"),
    }, providerStarted: false });
    expect(existsSync(marker)).toBe(false);
  });
  it("OC-04", () => {
    const root = fixture();
    mkdirSync(join(root, "source", "untracked"));
    writeFileSync(join(root, "source", "untracked", "AGENTS.md"), "# New authority\n");
    const outcome = workspaceObservation(root, [
      "const tracked = [ref(first,'AGENTS.md'),ref(first,'nested/AGENTS.md')];",
      "let refusal = null; try { await assertAgentInstructionsResolved(first,tracked,null); } catch(error) { refusal = String(error); }",
      "const actual = ref(first,'untracked/AGENTS.md');",
      "await assertAgentInstructionsResolved(first,[...tracked,actual],null);",
      "console.log(JSON.stringify({bytes:readFileSync(join(first,'untracked/AGENTS.md'),'utf8'),refusal}));",
    ].join("\n"));
    expect(outcome).toEqual({ bytes: "# New authority\n", refusal: expect.stringContaining("untracked/AGENTS.md") });
  });
  it("OC-05", () => {
    const root = fixture();
    const outcome = workspaceObservation(root, [
      "const stale = ref(first,'nested/AGENTS.md');",
      "writeFileSync(join(source,'nested/AGENTS.md'),'# Changed authority\\n');",
      "const second = join(root,'second'); await materializeStageInspectionWorkspace(source,second,baseline);",
      "const current = ref(second,'nested/AGENTS.md');",
      "let refusal=null; try { await assertAgentInstructionsResolved(second,[ref(second,'AGENTS.md'),stale],null); } catch(error) { refusal=String(error); }",
      "await assertAgentInstructionsResolved(second,[ref(second,'AGENTS.md'),current],null);",
      "console.log(JSON.stringify({bytes:readFileSync(join(second,'nested/AGENTS.md'),'utf8'),changed:stale.sha256!==current.sha256,refusal}));",
    ].join("\n"));
    expect(outcome).toEqual({ bytes: "# Changed authority\n", changed: true,
      refusal: expect.stringContaining("repository instruction bytes do not match resolved P1 authority: nested/AGENTS.md") });
  });
  it("OC-06", () => {
    const root = fixture();
    const outcome = workspaceObservation(root, [
      "const refs = [ref(first,'AGENTS.md'),ref(first,'nested/AGENTS.md')];",
      "(await import('node:fs')).unlinkSync(join(source,'nested/AGENTS.md'));",
      "const second=join(root,'second'); await materializeStageInspectionWorkspace(source,second,baseline);",
      "let refusal=null; try { await assertAgentInstructionsResolved(second,refs,null); } catch(error) { refusal=String(error); }",
      "console.log(JSON.stringify({absent:!existsSync(join(second,'nested/AGENTS.md')),refusal}));",
    ].join("\n"));
    expect(outcome).toEqual({ absent: true,
      refusal: expect.stringContaining("resolved P1 repository instruction is absent from admitted workspace: nested/AGENTS.md") });
  });
  it("OC-09", () => {
    const root = fixture();
    writeFileSync(join(root,"source","ignored-tree","AGENTS.md"), "# Ignored authority\n");
    const outcome = workspaceObservation(root, [
      "const refs = [ref(first,'AGENTS.md'),ref(first,'nested/AGENTS.md')];",
      "await assertAgentInstructionsResolved(first,refs,null);",
      "const instructions = await enumerateAgentInstructions(first);",
      "writeFileSync(join(source,'ignored-tree/AGENTS.md'),'# Changed ignored authority\\n');",
      "const second=join(root,'second'); const secondHash=await materializeStageInspectionWorkspace(source,second,baseline);",
      "await assertAgentInstructionsResolved(second,refs,null);",
      "console.log(JSON.stringify({same:firstHash===secondHash,instructions,after:await enumerateAgentInstructions(second),absent:!existsSync(join(second,'ignored-tree/AGENTS.md'))}));",
    ].join("\n"));
    expect(outcome).toEqual({ same: true, instructions:["AGENTS.md","nested/AGENTS.md"],
      after:["AGENTS.md","nested/AGENTS.md"],absent:true });
  });
  it("OC-12", () => {
    const root = fixture();
    const outcome = workspaceObservation(root,
      "console.log(JSON.stringify({bytes:readFileSync(join(first,'ignored-tree/tracked.txt'),'utf8')}));");
    expect(outcome).toEqual({ bytes: "tracked authority evidence\n" });
  });
  it("OC-37", () => {
    const root = fixture();
    const outcome = workspaceObservation(root, [
      "let failure=null; try { await admitProductiveOpenCode(join(root,'state'),first,{providerID:'simulation',id:'model'},",
      "{...process.env,PONTIVUS_ORDER_OPENCODE_BIN:join(root,'nonexistent-provider')},'STAGE',null,[ref(first,'AGENTS.md')],[]); }",
      "catch(error) {failure={classification:productiveInvocationFailureClassification(error),message:String(error)};}",
      "console.log(JSON.stringify(failure));",
    ].join("\n"));
    expect(outcome).toEqual({ classification: "PRECONDITION_FAILED",
      message: expect.stringContaining("nested/AGENTS.md") });
  });
  it("OC-56", () => {
    for (const path of ["src/daemon/stage.ts","src/daemon/execution.ts"]) {
      const source = read(path);
      expect(source).toMatch(/\badmitProductiveOpenCode\s*\(/);
      expect(source).not.toMatch(/\b(?:startOpenCodeServer|createBoundOpenCodeSession|createOpenCodeSession)\s*\(/);
    }
    const owner = read("src/shell/opencode.ts");
    expect(owner).toContain("export const admitProductiveOpenCode");
    expect(owner).toMatch(/await createBoundOpenCodeSession\(/);
  });
  it("OC-58", () => {
    const callers = [...sourceFiles("src"), ...sourceFiles("ui/src")].flatMap(path =>
      [...read(path).matchAll(/(?:\bclient\.session\.create|\bcreateOpenCodeSession)\s*\(/g)].map(() => relative(".",path)));
    expect(callers).toEqual(["src/shell/opencode.ts"]);
    expect(read("src/shell/opencode.ts")).toMatch(/const createBoundOpenCodeSession\s*=/);
  });
  it("OC-62", () => {
    const violations = [...sourceFiles("src"), ...sourceFiles("ui/src")].filter(path =>
      /(?:session\.instruction|instruction\.create)\s*(?:\.|\()/g.test(read(path)));
    expect(violations).toEqual([]);
  });
});
