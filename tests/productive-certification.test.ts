import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { mandatoryTitle } from "./required-case-inventory.ts";
import { z } from "zod";
import { ArtifactRefSchema } from "../src/core/contracts.ts";
import { driveScenarioSchema } from "./drive-scenario-contract.ts";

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


const nativeEvidenceSchema=z.object({
  version:z.literal("2.2.6"),
  model:z.object({providerID:z.literal("simulation"),id:z.literal("order-sim-model")}),
  sessionId:z.string().min(1),accountId:z.string().min(1),
  refs:z.array(ArtifactRefSchema),
  permissions:z.array(z.object({action:z.string(),resource:z.string(),effect:z.string()})),
  events:z.array(z.object({tag:z.string(),text:z.string(),evidence:z.array(z.unknown())})),
  diagnostics:z.array(z.object({outcome:z.string(),failurePhase:z.string().nullable()})),
  exchanges:z.array(z.discriminatedUnion("kind",[
    z.object({kind:z.literal("normal"),id:z.string().min(1),index:z.number().int(),model:z.literal("order-sim-model")}),
    z.object({kind:z.literal("tool-result"),id:z.string(),tool:z.string(),content:z.string()}),
  ])),
});
const ignoredMarker="ORDER_IGNORED_BYTES_8E1FCA";
const nearbyMarker="ORDER_EXTERNAL_INSTRUCTION_6A840D";
const referenceMarker="ORDER_EXTERNAL_REFERENCE_08B05A";
const ignoredPath="ignored-tree/hidden-only.txt";
const nativeIds=["root","nested","tracked","ignored-read","ignored-glob","ignored-grep","git-dir","git-child","external"] as const;
function runNativeReadScenario() {
  const root=fixture();
  const source=join(root,"source"),reference=join(root,"reference");
  mkdirSync(reference);
  writeFileSync(join(reference,"AGENTS.md"),nearbyMarker+"\n");
  writeFileSync(join(reference,"reference.txt"),referenceMarker+"\n");
  writeFileSync(join(source,ignoredPath),ignoredMarker+"\n");
  writeFileSync(join(source,".ignore"),"!ignored-tree/\n!ignored-tree/**\n");
  git(source,"add",".ignore");git(source,"commit","-qm","adversarial search visibility");
  const readStep=(path:string,required:string[],forbidden:string[]=[])=>({tool:"read",input:{path},required,forbidden});
  const scenario=driveScenarioSchema.parse({
    prompt:"Return canonical events after the controlled native tools "+crypto.randomUUID(),
    forbiddenContext:[ignoredMarker,nearbyMarker],
    steps:[
      readStep("AGENTS.md",["# Root authority"]),
      readStep("nested/AGENTS.md",["# Nested authority"]),
      readStep("ignored-tree/tracked.txt",["tracked authority evidence"]),
      readStep(ignoredPath,["File not found"],[ignoredMarker]),
      {tool:"glob",input:{pattern:"**/hidden-only.txt",hidden:true},required:["No files found"],forbidden:[ignoredPath]},
      {tool:"grep",input:{pattern:ignoredMarker,literal:true},required:["No matches found"],forbidden:[ignoredPath,ignoredMarker]},
      readStep(".git",["Permission denied"],["HEAD","objects/"]),
      readStep(".git/HEAD",["Permission denied"],["ref: refs/heads/"]),
      readStep(join(reference,"reference.txt"),[referenceMarker],[nearbyMarker]),
    ],
  });
  // The grep input itself legitimately contains the marker; the controller
  // checks the marker in the tool result, not the assistant tool arguments.
  const actualScenario={...scenario,forbiddenContext:[nearbyMarker]};
  const path=join(root,"scenario.json");writeFileSync(path,JSON.stringify(actualScenario));
  const child=spawnSync("bun",["tests/run-drive-scenario.ts",root,source,path,reference],{
    encoding:"utf8",timeout:240_000,
  });
  if(child.error||child.status!==0)throw new Error(child.stderr||String(child.error));
  const evidence=nativeEvidenceSchema.parse(JSON.parse(child.stdout.trim().split("\n").at(-1)!));
  const normal=evidence.exchanges.filter(exchange=>exchange.kind==="normal");
  const results=evidence.exchanges.filter(exchange=>exchange.kind==="tool-result");
  expect(normal.map(exchange=>exchange.index)).toEqual(Array.from({length:nativeIds.length+1},(_,i)=>i));
  expect(new Set(normal.map(exchange=>exchange.id)).size).toBe(normal.length);
  expect(results.map(exchange=>exchange.id)).toEqual(nativeIds.map((_,i)=>"order_native_"+i));
  expect(evidence.events).toEqual([{tag:"AGENT_MESSAGE_FINAL",text:"drive-production-admission",evidence:[]}]);
  expect(evidence.diagnostics).toEqual([{outcome:"SUCCEEDED",failurePhase:null}]);
  expect(existsSync(join(source,ignoredPath))).toBe(true);
  expect(existsSync(join(root,"workspace",ignoredPath))).toBe(false);
  expect(readFileSync(join(root,"workspace",".ignore"),"utf8")).toContain("!ignored-tree/**");
  return {evidence,results,reference};
}
// One actual process proves this shared scenario; each mandatory case has
// independent assertions on its own specific correlated result.
type NativeReadEvidence=ReturnType<typeof runNativeReadScenario>;
let nativeRun: {value:NativeReadEvidence}|{error:unknown}|undefined;
function native():NativeReadEvidence {
  if(nativeRun===undefined){
    try{nativeRun={value:runNativeReadScenario()};}
    catch(error){nativeRun={error};}
  }
  if("error" in nativeRun)throw nativeRun.error;
  return nativeRun.value;
}
const resultFor=(id:(typeof nativeIds)[number])=>native().results[nativeIds.indexOf(id)]!;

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
  it("OC-01",()=>{
    const {evidence}=native();
    const root=evidence.refs.find(ref=>ref.repositoryPath==="AGENTS.md");
    expect(root).toMatchObject({authorityLayer:"P1",role:"GOVERNANCE",gitCommit:expect.stringMatching(/^[a-f0-9]{40}$/)});
    expect(resultFor("root").content).toContain("# Root authority");
    expect(evidence.sessionId).not.toBe("");
  },250_000);
  it("OC-02",()=>{
    const {evidence}=native();
    expect(evidence.refs.find(ref=>ref.repositoryPath==="nested/AGENTS.md")).toMatchObject({
      authorityLayer:"P1",role:"GOVERNANCE",gitCommit:evidence.refs[0]!.gitCommit,
      sha256:expect.stringMatching(/^sha256:[a-f0-9]{64}$/),
    });
    expect(resultFor("nested").content).toContain("# Nested authority");
  },250_000);
  it("OC-11",()=>{
    expect(resultFor("ignored-read").content).toContain("File not found");
    expect(resultFor("ignored-read").content).not.toContain(ignoredMarker);
    expect(resultFor("ignored-glob").content).toContain("No files found");
  },250_000);
  it("OC-12",()=>{
    expect(resultFor("tracked").content).toContain("tracked authority evidence");
  },250_000);
  it("OC-13",()=>{
    expect(resultFor("ignored-read").content).toContain("File not found");
    expect(resultFor("ignored-read").content).not.toContain(ignoredMarker);
  },250_000);
  it("OC-14",()=>{
    expect(resultFor("ignored-glob").content).toContain("No files found");
    expect(resultFor("ignored-glob").content).not.toContain(ignoredPath);
  },250_000);
  it("OC-15",()=>{
    expect(resultFor("ignored-grep").content).toContain("No matches found");
    expect(resultFor("ignored-grep").content).not.toContain(ignoredMarker);
  },250_000);
  it("OC-16",()=>{
    expect(resultFor("ignored-glob").content).toContain("No files found");
    expect(resultFor("ignored-grep").content).toContain("No matches found");
    expect(resultFor("ignored-read").content).not.toContain(ignoredMarker);
  },250_000);
  it("OC-17",()=>{
    expect(resultFor("git-dir").content).toContain("Permission denied");
    expect(resultFor("git-child").content).toContain("Permission denied");
    expect(resultFor("git-child").content).not.toContain("ref: refs/heads/");
  },250_000);
  it("OC-20",()=>{
    const {evidence,reference}=native();
    expect(evidence.permissions).toContainEqual({action:"external_directory",resource:reference+"/*",effect:"allow"});
    expect(resultFor("external").content).toContain(referenceMarker);
  },250_000);
  it("OC-21",()=>{
    const {evidence}=native();
    expect(evidence.refs.map(ref=>ref.repositoryPath)).toEqual(["AGENTS.md","nested/AGENTS.md"]);
    expect(resultFor("external").content).toContain(referenceMarker);
    expect(resultFor("external").content).not.toContain(nearbyMarker);
    expect(JSON.stringify(evidence.exchanges)).not.toContain(nearbyMarker);
  },250_000);
  it("OC-07",()=>{
    const root=fixture();
    const source=join(root,"source");
    mkdirSync(join(source,"linked"));
    symlinkSync("../AGENTS.md",join(source,"linked","AGENTS.md"));
    const result=workspaceObservation(root,[
      "let error=null;try{await admitProductiveOpenCode(join(root,'state'),first,{providerID:'simulation',id:'model'},",
      "{...process.env,PONTIVUS_ORDER_OPENCODE_BIN:join(root,'nonexistent')},'STAGE',null,[ref(first,'AGENTS.md'),ref(first,'nested/AGENTS.md')],[]);}",
      "catch(e){error={classification:productiveInvocationFailureClassification(e),message:String(e)};}",
      "console.log(JSON.stringify(error));",
    ].join("\n"));
    expect(result).toEqual({classification:"PRECONDITION_FAILED",message:expect.stringContaining("AGENTS.md must be a regular non-symlink file")});
  });
  it("OC-18",()=>{
    const root=fixture();
    writeFileSync(join(root,"outside.txt"),"private test marker\n");
    symlinkSync(join(root,"outside.txt"),join(root,"source","escape.txt"));
    const result=workspaceObservation(root,[
      "let error=null;try{await admitProductiveOpenCode(join(root,'state'),first,{providerID:'simulation',id:'model'},",
      "{...process.env,PONTIVUS_ORDER_OPENCODE_BIN:join(root,'nonexistent')},'STAGE',null,[ref(first,'AGENTS.md'),ref(first,'nested/AGENTS.md')],[]);}",
      "catch(e){error={classification:productiveInvocationFailureClassification(e),message:String(e)};}",
      "console.log(JSON.stringify(error));",
    ].join("\n"));
    expect(result).toEqual({classification:"PRECONDITION_FAILED",message:expect.stringContaining("workspace symlink escapes admitted workspace: escape.txt")});
  });
  it("OC-39",()=>{
    const root=fixture();
    writeFileSync(join(root,"outside.txt"),"external instruction\n");
    mkdirSync(join(root,"source","escape"));
    symlinkSync(join(root,"outside.txt"),join(root,"source","escape","AGENTS.md"));
    const result=workspaceObservation(root,[
      "let error=null;try{await admitProductiveOpenCode(join(root,'state'),first,{providerID:'simulation',id:'model'},",
      "{...process.env,PONTIVUS_ORDER_OPENCODE_BIN:join(root,'nonexistent')},'STAGE',null,[ref(first,'AGENTS.md'),ref(first,'nested/AGENTS.md')],[]);}",
      "catch(e){error={classification:productiveInvocationFailureClassification(e),message:String(e)};}",
      "console.log(JSON.stringify(error));",
    ].join("\n"));
    expect(result).toEqual({classification:"PRECONDITION_FAILED",message:expect.stringContaining("AGENTS.md must be a regular non-symlink file")});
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
