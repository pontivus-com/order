import { spawnSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import {
  buildOrderConfig,
  readOrderConfig,
  readOrderConfigForUpgrade,
  readOrderConfigState,
  writeOrderConfig,
  writeOrderConfigExpected,
} from "../src/shell/config.ts";
import {
  filesystemTypeIsSupported,
  loadOrCreateDaemonToken,
  newWorkItemId,
  resolveStateRoot,
  secureTokenHex,
  statePaths,
} from "../src/shell/runtime.ts";

const temporary: string[] = [];

const tempDir = (prefix: string): string => {
  const path = mkdtempSync(join(tmpdir(), prefix));
  temporary.push(path);
  return path;
};

afterEach(() => {
  for (const path of temporary.splice(0)) {
    rmSync(path, { recursive: true, force: true });
  }
});

const run = (
  argv: readonly string[],
  cwd: string,
  options: { readonly allowFailure?: boolean } = {},
) => {
  const result = spawnSync(argv[0]!, argv.slice(1), {
    cwd,
    encoding: "utf8",
    env: { ...process.env, GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: "/dev/null", GIT_TERMINAL_PROMPT: "0" },
  });
  if (!options.allowFailure && result.status !== 0) {
    throw new Error(`${argv.join(" ")} failed: ${result.stderr}`);
  }
  return result;
};

const bunEval = (code: string, cwd: string): string => {
  const result = run(["bun", "--eval", code], cwd);
  return result.stdout.trim();
};

const initGitRepo = (root: string): string => {
  run(["git", "init", "-q"], root);
  run(["git", "config", "user.name", "Order Test"], root);
  run(["git", "config", "user.email", "order@example.invalid"], root);
  writeFileSync(join(root, "AGENTS.md"), "# root\n");
  mkdirSync(join(root, "nested"));
  writeFileSync(join(root, "nested", "AGENTS.md"), "# nested\n");
  writeFileSync(join(root, "file.txt"), "baseline\n");
  run(["git", "add", "."], root);
  run(["git", "commit", "-qm", "baseline"], root);
  return run(["git", "rev-parse", "HEAD"], root).stdout.trim();
};

describe("direct repository-local Git identity", () => {
  it("preserves direct values, rejects duplicate values and stale expected identity, and repairs missing values", () => {
    const root = tempDir("order-git-identity-");
    initGitRepo(root);
    run(["git","config","--local","--unset","user.email"],root);
    const output = JSON.parse(bunEval(`
      const r = await import("./src/shell/repository.ts");
      const root = ${JSON.stringify(root)};
      const before = await r.repositoryLocalIdentity(root);
      const after = await r.repairRepositoryLocalIdentity(root,before,"Order Test","new@example.invalid");
      let stale = false;
      try { await r.repairRepositoryLocalIdentity(root,before,"Wrong","wrong@example.invalid"); } catch { stale = true; }
      console.log(JSON.stringify({before,after,stale,final:await r.repositoryLocalIdentity(root)}));
    `,process.cwd()));
    expect(output.before).toEqual({authorNameValues:["Order Test"],authorEmailValues:[]});
    expect(output.after).toEqual({authorNameValues:["Order Test"],authorEmailValues:["new@example.invalid"]});
    expect(output.stale).toBe(true);
    expect(output.final).toEqual(output.after);
    run(["git","config","--local","--add","user.name","Duplicate"],root);
    const duplicate = JSON.parse(bunEval(`
      const r = await import("./src/shell/repository.ts");
      const root = ${JSON.stringify(root)};
      const before = await r.repositoryLocalIdentity(root);
      let rejected = false;
      try { await r.repairRepositoryLocalIdentity(root,before,"Replacement","new@example.invalid"); } catch { rejected = true; }
      console.log(JSON.stringify({before,rejected,after:await r.repositoryLocalIdentity(root)}));
    `,process.cwd()));
    expect(duplicate.before.authorNameValues).toEqual(["Order Test","Duplicate"]);
    expect(duplicate.rejected).toBe(true);
    expect(duplicate.after).toEqual(duplicate.before);
  });
  it("does not mistake included identity for direct values and preserves included bytes", () => {
    const root=tempDir("order-git-include-");
    initGitRepo(root);
    const included=join(root,"identity.inc");
    const original="[user]\n\tname = Included Name\n\temail = included@example.invalid\n";
    writeFileSync(included,original);
    run(["git","config","--local","--unset","user.name"],root);
    run(["git","config","--local","--unset","user.email"],root);
    run(["git","config","--local","include.path",included],root);
    expect(run(["git","config","--includes","--get","user.name"],root).stdout.trim()).toBe("Included Name");
    const result=JSON.parse(bunEval(`
      const r=await import("./src/shell/repository.ts");
      const root=${JSON.stringify(root)},before=await r.repositoryLocalIdentity(root);
      const written=await r.repairRepositoryLocalIdentity(root,before,"Direct Name","direct@example.invalid");
      await r.restoreRepositoryLocalIdentity(root,before,written);
      console.log(JSON.stringify({before,written,restored:await r.repositoryLocalIdentity(root)}));
    `,process.cwd()));
    expect(result.before).toEqual({authorNameValues:[],authorEmailValues:[]});
    expect(result.written).toEqual({authorNameValues:["Direct Name"],authorEmailValues:["direct@example.invalid"]});
    expect(result.restored).toEqual(result.before);
    expect(readFileSync(included,"utf8")).toBe(original);
  });

  it("compensates a partial real Git failure and refuses to overwrite external identity drift", () => {
    const root=tempDir("order-git-partial-");
    initGitRepo(root);
    const wrapper=tempDir("order-git-wrapper-");
    const git=run(["which","git"],root).stdout.trim();
    const writeWrapper=(drift:boolean)=>writeFileSync(join(wrapper,"git"),[
      "#!/bin/sh",
      'case "$*" in',
      '  *"user.email repaired@example.invalid"*) exit 91;;',
      '  *"user.name Repaired Name"*)',
      '    '+JSON.stringify(git)+' "$@" || exit $?',
      ...(drift?['    '+JSON.stringify(git)+' config --local user.name "External Writer"']:[]),
      '    exit $?;;',
      'esac',
      'exec '+JSON.stringify(git)+' "$@"',
      "",
    ].join("\n"),{mode:0o755});
    const exercise=()=>JSON.parse(bunEval(`
      process.env.PATH=${JSON.stringify(wrapper)}+":"+process.env.PATH;
      const r=await import("./src/shell/repository.ts");
      const root=${JSON.stringify(root)},before=await r.repositoryLocalIdentity(root);
      let failure="";
      try{await r.repairRepositoryLocalIdentity(root,before,"Repaired Name","repaired@example.invalid")}catch(error){failure=String(error)}
      console.log(JSON.stringify({before,failure,after:await r.repositoryLocalIdentity(root)}));
    `,process.cwd()));
    writeWrapper(false);
    const partial=exercise();
    expect(partial.failure).toMatch(/91|failed/i);
    expect(partial.after).toEqual(partial.before);
    writeWrapper(true);
    const drift=exercise();
    expect(drift.failure).toContain("recovery incomplete");
    expect(drift.after).toEqual({authorNameValues:["External Writer"],authorEmailValues:["order@example.invalid"]});
  });
});

describe("source-aware framework authority", () => {
  it("T05 selects every actual pinned owner and retains exact source bytes without adopter copying", () => {
    const stateRoot=tempDir("order-source-custody-");
    const adopter=tempDir("order-source-adopter-");
    const result=JSON.parse(bunEval(`
      const fs=await import("node:fs");
      const path=await import("node:path");
      const project=await import("./src/shell/project.ts");
      const core=await import("./src/core/authority-selection.ts");
      const custody=await import("./src/shell/authority-bytes.ts");
      const rt=await import("./src/shell/runtime.ts");
      const manifest=project.parseProjectManifestText(fs.readFileSync("pontivus-order.toml","utf8"));
      const root=${JSON.stringify(stateRoot)},adopter=${JSON.stringify(adopter)};
      const selected=[];
      const decoder=new TextDecoder("utf-8",{fatal:true,ignoreBOM:true});
      for(const [ref,selection] of Object.entries(core.orderAuthoritySelectors)){
        const source=manifest.refs[ref];
        if(!source||source!==manifest.refs[selection.ownerVersion])throw Error("owner mismatch "+ref);
        const bytes=new Uint8Array(fs.readFileSync(source));
        const projected=core.selectOrderAuthorityRanges(ref,bytes);
        const full=projected.ranges.map(([a,b])=>decoder.decode(bytes.subarray(a,b))).join("");
        if(!full.trim())throw Error("empty "+ref);
        const entry={repositoryPath:source,authorityLayer:selection.authorityLayer,sha256:rt.sha256(bytes),
          orderSource:{ref,ownerVersion:selection.ownerVersion,ranges:projected.ranges},conditional:projected.conditional};
        const artifact={id:"artifact_"+crypto.randomUUID(),workItemId:"work_11111111-1111-4111-8111-111111111111",
          repositoryPath:source,role:"GOVERNANCE",authorityLayer:selection.authorityLayer,sha256:entry.sha256,gitCommit:"a".repeat(40),
          orderSource:core.applicableOrderSource(entry,[])};
        custody.retainOrderAuthority(root,[adopter],artifact,bytes);
        if(!rt.byteEqual(await custody.readArtifactBytes(root,adopter,artifact),bytes))throw Error("wrong custody bytes "+ref);
        selected.push({ref,source,owner:selection.ownerVersion,sha256:entry.sha256,full,artifact});
      }
      const legacy=selected.find(value=>value.ref==="GW-DOC-CANONICAL-CONTRACTS-V2");
      if(!legacy||legacy.full.includes("Every \\x60acceptanceRefs\\x60 and \\x60authorityRefs\\x60 value must resolve through the same manifest's"))
        throw Error("superseded same-manifest lookup leaked");
      const current=selected.find(value=>value.ref==="GW-DOC-CANONICAL-CONTRACTS-V3");
      if(!current||!current.full.includes("Absence of \\x60orderSource\\x60 preserves")||
          current.full.includes("Order-source material custody")||current.full.includes("SQLite v4 acceptance-event foundation")||
          current.full.includes("Acceptance transport and presentation realization")||
          current.full.includes("Productive admission implementation realization"))
        throw Error("current P6 semantic projection missing or contaminated");
      const sourceBinding=selected.find(value=>value.ref==="GW-SPEC-ORDER-SOURCE-BINDING");
      const admission=selected.find(value=>value.ref==="GW-SPEC-ORDER-PRODUCTIVE-ADMISSION");
      const signed=selected.find(value=>value.ref==="GW-SPEC-ORDER-SIGNED-EXECUTION");
      const acceptance=selected.find(value=>value.ref==="GW-SPEC-ORDER-CANDIDATE-ACCEPTANCE");
      if(!sourceBinding?.full.includes("explicit stage/task refs resolve")||
          sourceBinding.full.includes("Approval freshness is computed")||
          !admission?.full.includes("Durable-decision human input")||
          admission.full.includes("Candidate instruction immutability")||
          !signed?.full.includes("Approval freshness is computed")||
          signed.full.includes("Provider-specific permission realization")||
          !acceptance?.full.includes("Acceptance observation and admission law")||
          acceptance.full.includes("Acceptance event storage realization"))
        throw Error("stage-distinct current contract projection violated");
      const authoring=await import("./src/core/work-item-source.ts");
      for(const ref of [...core.mandatoryOrderInstallationRefs(),...authoring.pinnedOrderAuthoringRefs()]){
        if(!selected.some(value=>value.ref===ref))throw Error("missing mandatory installed ref "+ref);
      }
      const r1=core.mandatoryOrderRuntimeRefs("R1"),r3=core.mandatoryOrderRuntimeRefs("R3");
      if(r1.includes("GW-SPEC-ORDER-SIGNED-EXECUTION")||r1.includes("GW-SPEC-ORDER-CANDIDATE-ACCEPTANCE")||
          !r1.includes("GW-SPEC-ORDER-PRODUCTIVE-ADMISSION")||
          !r3.includes("GW-SPEC-ORDER-SIGNED-EXECUTION")||!r3.includes("GW-SPEC-ORDER-CANDIDATE-ACCEPTANCE"))
        throw Error("wrong stage applicability");
      const defaults=(await import("./src/core/contracts.ts")).defaultRuleIds;
      const conditions=[
        [["GW-P1-DOD","GW-P1-FCIS"],"domain behavior is functions over canonical typed data"],
        [["GW-P1-DOD","GW-P1-STRICT-TYPING"],"tagged unions/enums plus explicit dispatch"],
        [["GW-P1-DOD","GW-P1-FCIS","GW-P1-SOC"],"Order-style application code does not define"],
        [["GW-P1-DOD","GW-P1-DRY","GW-P1-CANONICAL-OWNERSHIP"],"DTO families and parallel"],
        [["GW-P1-DRY","GW-P1-CANONICAL-OWNERSHIP"],"transport and persistence encode"],
        [["GW-P1-FCIS","GW-P1-SOC"],"vendor/framework objects stay"],
        [["GW-P1-SOC"],"Module size, LOC and function count may be used"],
      ];
      for(const overridden of [[],...defaults.map(ref=>[ref]),["GW-P1-FCIS","GW-P1-STRICT-TYPING"],["GW-P1-DOD","GW-P1-DRY"]]){
        const inherited=defaults.filter(ref=>!overridden.includes(ref));
        const full=inherited.map(ref=>{
          const selection=core.orderAuthoritySelectors[ref],bytes=new Uint8Array(fs.readFileSync(manifest.refs[ref]));
          const projected=core.selectOrderAuthorityRanges(ref,bytes);
          const entry={orderSource:{ref,ownerVersion:selection.ownerVersion,ranges:projected.ranges},conditional:projected.conditional};
          return core.applicableOrderSource(entry,inherited).ranges.map(([a,b])=>decoder.decode(bytes.subarray(a,b))).join("");
        }).join("");
        for(const [requires,marker] of conditions){
          if(full.includes(marker)!==requires.every(ref=>inherited.includes(ref)))throw Error("wrong default condition "+marker);
        }
        if(full.includes("Order itself adopts this default without exception"))throw Error("self-adoption leaked");
        for(const ref of inherited)if(!full.includes("**"+ref+" —"))throw Error("independent inherited rule lost "+ref);
      }
      const item=selected[0],blob=path.join(root,"authority","sha256",item.sha256.slice(7));
      fs.writeFileSync(blob,"tampered");
      let tamperRejected=false;try{await custody.readArtifactBytes(root,adopter,item.artifact)}catch{tamperRejected=true}
      fs.rmSync(blob);
      let missingRejected=false;try{await custody.readArtifactBytes(root,adopter,item.artifact)}catch{missingRejected=true}
      console.log(JSON.stringify({refs:selected.map(value=>value.ref),tamperRejected,missingRejected,
        adopterEmpty:fs.readdirSync(adopter).length===0}));
    `,process.cwd()));
    expect(result.refs).toContain("GW-DOC-LIFECYCLE-CONTEXT-V1");
    expect(result.refs).toContain("GW-DOC-CANONICAL-CONTRACTS-V3");
    expect(result.refs).toContain("GW-P1-DOC-CANONICALITY");
    expect(new Set(result.refs).size).toBe(result.refs.length);
    expect(result).toMatchObject({tamperRejected:true,missingRejected:true,adopterEmpty:true});
  });
});

describe("runtime shell", () => {
  it("retains current incomplete v4 exactly during installer update without prompting", () => {
    const home = tempDir("order-update-home-");
    const stateRoot = tempDir("order-update-state-");
    const referenceRoot = tempDir("order-reference-root-");
    const config = buildOrderConfig(null, [], [referenceRoot]);
    writeOrderConfig(stateRoot, config);
    const before = readOrderConfigState(stateRoot);

    const output = JSON.parse(bunEval(`
      const setup = await import("./src/shell/setup.ts");
      const cfg = await import("./src/shell/config.ts");
      const stdout = [];
      let prompts = 0;
      const code = await setup.runInstallerGuidedSetup(
        {
          ...process.env,
          HOME: ${JSON.stringify(home)},
          PONTIVUS_ORDER_STATE_ROOT: ${JSON.stringify(stateRoot)},
        },
        (value) => stdout.push(value),
        async () => {
          prompts += 1;
          return "";
        },
        true,
        { snapshot: cfg.captureInstallerConfigSnapshot(${JSON.stringify(stateRoot)}), onPublished: () => {} },
        () => {},
      );
      console.log(JSON.stringify({
        code,
        prompts,
        state: cfg.readOrderConfigState(${JSON.stringify(stateRoot)}),
        stdout: stdout.join(""),
      }));
    `, process.cwd())) as {
      code: number;
      prompts: number;
      state: unknown;
      stdout: string;
    };

    expect(output.code).toBe(0);
    expect(output.prompts).toBe(0);
    expect(output.state).toEqual(before);
    expect(output.stdout).toContain("requires operator action");
  });

  it("resolves state-root precedence exactly and rejects relative configured bases", () => {
    expect(resolveStateRoot({
      PONTIVUS_ORDER_STATE_ROOT: "/explicit",
      XDG_STATE_HOME: "/xdg",
      HOME: "/home/test",
    })).toBe("/explicit");
    expect(resolveStateRoot({ XDG_STATE_HOME: "/xdg", HOME: "/home/test" })).toBe("/xdg/pontivus-order");
    expect(resolveStateRoot({ HOME: "/home/test" })).toBe("/home/test/.local/state/pontivus-order");
    expect(() => resolveStateRoot({ PONTIVUS_ORDER_STATE_ROOT: "relative", HOME: "/home/test" })).toThrow();
    expect(() => resolveStateRoot({ XDG_STATE_HOME: "relative", HOME: "/home/test" })).toThrow();
    expect(() => resolveStateRoot({ HOME: "relative" })).toThrow();
    expect(() => resolveStateRoot({})).toThrow();
  });


  it("owns the exact supported filesystem allowlist", () => {
    expect(filesystemTypeIsSupported(0x0000ef53)).toBe(true);
    expect(filesystemTypeIsSupported(0x58465342)).toBe(true);
    expect(filesystemTypeIsSupported(0x9123683e)).toBe(true);
    expect(filesystemTypeIsSupported(0xf2f52010)).toBe(true);
    expect(filesystemTypeIsSupported(0x01021994)).toBe(false);
    expect(filesystemTypeIsSupported(0x794c7630)).toBe(false);
  });

  it("generates canonical UUID ids and 256-bit lowercase-hex tokens", () => {
    expect(newWorkItemId()).toMatch(/^work_[0-9a-f-]{36}$/);
    expect(secureTokenHex()).toMatch(/^[0-9a-f]{64}$/);
  });

  it("creates, reuses, and fail-closes daemon-token files", () => {
    const root = tempDir("order-token-");
    const token = loadOrCreateDaemonToken(root);
    const path = statePaths(root).daemonToken;
    expect(token).toMatch(/^[0-9a-f]{64}$/);
    expect(readFileSync(path, "utf8")).toBe(token);
    expect(loadOrCreateDaemonToken(root)).toBe(token);

    chmodSync(path, 0o644);
    expect(() => loadOrCreateDaemonToken(root)).toThrow();
  });

  it("rejects a symlinked daemon-token rather than replacing it", () => {
    const root = tempDir("order-token-link-");
    const outside = join(root, "outside");
    writeFileSync(outside, "a".repeat(64));
    symlinkSync(outside, statePaths(root).daemonToken);
    expect(() => loadOrCreateDaemonToken(root)).toThrow();
  });

  it("persists canonical owner-only productive configuration", () => {
    const state = tempDir("order-config-");
    const repositories = tempDir("order-repositories-");
    const reference = tempDir("order-reference-");
    const config = buildOrderConfig(
      { providerID: "opencode", id: "glm-5.3-flash-free" },
      [repositories, repositories],
      [reference],
    );
    expect(writeOrderConfig(state, config)).toEqual(config);
    expect(readOrderConfig(state)).toEqual(config);
    expect(statSync(statePaths(state).config).mode & 0o777).toBe(0o600);

    chmodSync(statePaths(state).config, 0o644);
    expect(() => readOrderConfig(state)).toThrow();
  });

  it("keeps configured v4 path identities readable after an external root disappears", () => {
    const state = tempDir("order-config-drift-");
    const repository = tempDir("order-config-drift-repository-");
    const config = buildOrderConfig(
      { providerID: "opencode", id: "glm-5.3-flash-free" },
      [repository],
      [],
    );
    writeOrderConfig(state, config);
    rmSync(repository, { recursive: true, force: true });

    expect(readOrderConfig(state)).toEqual(config);
  });

  it("supports valid incomplete v4 configuration and expected-hash replacement", () => {
    const state = tempDir("order-config-v4-incomplete-");
    const incomplete = buildOrderConfig(null, [], []);
    expect(incomplete).toEqual({
      version: 4,
      model: null,
      repositoryRoots: [],
      referenceRoots: [],
    });
    writeOrderConfig(state, incomplete);
    const current = readOrderConfigState(state);

    const stale = writeOrderConfigExpected(
      state,
      ("sha256:" + "0".repeat(64)),
      incomplete,
    );
    expect(stale.tag).toBe("STALE");
    expect(readOrderConfigState(state)).toEqual(current);

    const repository = tempDir("order-config-v4-repository-");
    const replacement = buildOrderConfig(
      { providerID: "opencode", id: "glm-5.3-flash-free" },
      [repository],
      [],
    );
    const updated = writeOrderConfigExpected(state, current.sha256, replacement);
    expect(updated.tag).toBe("UPDATED");
    if (updated.tag !== "UPDATED") throw new Error("expected config update");
    expect(updated.state.config).toEqual(replacement);
    expect(updated.state.sha256).not.toBe(current.sha256);
  });

  it("reads v3 only through the upgrade boundary", () => {
    const state = tempDir("order-config-v3-upgrade-");
    const repository = tempDir("order-config-v3-repository-");
    const path = statePaths(state).config;
    writeFileSync(path, JSON.stringify({
      version: 3,
      model: { providerID: "opencode", id: "glm-5.3-flash-free" },
      repositoryRoots: [repository],
      referenceRoots: [],
    }) + "\n", { mode: 0o600 });
    chmodSync(path, 0o600);

    expect(readOrderConfigForUpgrade(state)).toEqual({
      version: 3,
      model: { providerID: "opencode", id: "glm-5.3-flash-free" },
      repositoryRoots: [repository],
      referenceRoots: [],
    });
    expect(() => readOrderConfig(state)).toThrow();
  });

  it("rejects overlapping target, reference and state roots", () => {
    const target = tempDir("order-target-disjoint-");
    const reference = tempDir("order-reference-disjoint-");

    expect(() => buildOrderConfig(
      { providerID: "opencode", id: "glm-5.3-flash-free" },
      [target],
      [target],
    )).toThrow(/path-disjoint/);

    const nestedReference = join(target, "reference");
    mkdirSync(nestedReference);
    expect(() => buildOrderConfig(
      { providerID: "opencode", id: "glm-5.3-flash-free" },
      [target],
      [nestedReference],
    )).toThrow(/path-disjoint/);

    const stateInsideTarget = join(target, "state");
    mkdirSync(stateInsideTarget);
    const config = buildOrderConfig(
      { providerID: "opencode", id: "glm-5.3-flash-free" },
      [target],
      [reference],
    );
    expect(() => writeOrderConfig(stateInsideTarget, config)).toThrow(/path-disjoint/);
  });
});

describe("project manifest shell", () => {
  it("provisions a minimal beta-update manifest from exact repository facts", () => {
    const root = tempDir("order-project-bootstrap-");
    writeFileSync(join(root, "AGENTS.md"), "# repository authority\n");
    spawnSync("git", ["init", "-q"], { cwd: root });
    spawnSync("git", ["config", "user.name", "Order Test"], { cwd: root });
    spawnSync("git", ["config", "user.email", "order@example.invalid"], { cwd: root });
    spawnSync("git", ["add", "AGENTS.md"], { cwd: root });
    spawnSync("git", ["commit", "-qm", "fixture"], { cwd: root });

    const output = bunEval(`
      const p = await import("./src/shell/project.ts");
      const first = await p.prepareProjectRootForInstall(${JSON.stringify(root)}, () => {});
      const manifest = await p.loadValidatedProjectManifest(${JSON.stringify(root)});
      const second = await p.prepareProjectRootForInstall(${JSON.stringify(root)}, () => {});
      console.log(JSON.stringify({ first, manifest, second }));
    `, process.cwd());
    const parsed = JSON.parse(output);
    expect(parsed.first[0]).toBe(root);
    expect(parsed.first[1]).toBe(join(root, "pontivus-order.toml"));
    expect(parsed.manifest.projectId).toBe(basename(root).toLowerCase());
    expect(parsed.manifest.authority).toEqual({
      p1: ["AGENTS.md"],
      p2: [],
      p3: [],
      p4: [],
      p5: [],
      p6: [],
    });
    expect(parsed.manifest.refs).toEqual({});
    expect(parsed.manifest.concerns).toEqual({});
    expect(parsed.manifest.verification).toEqual({});
    expect(parsed.manifest.workItems).toEqual({ root: "docs/order/work-items" });
    expect(parsed.second).toEqual([root, null]);
  });

  it("parses TOML, expands authority deterministically, resolves exact refs and concerns", () => {
    const root = tempDir("order-project-");
    mkdirSync(join(root, "docs"));
    mkdirSync(join(root, "src"));
    writeFileSync(join(root, "AGENTS.md"), "# authority\n");
    writeFileSync(join(root, "docs", "requirements.md"), "# requirements\n");
    writeFileSync(join(root, "docs", "contracts.md"), "# contracts\n");
    writeFileSync(join(root, "src", "x.ts"), "export {};\n");
    writeFileSync(join(root, "pontivus-order.toml"), `version = 1
projectId = "fixture"

[authority]
p1 = ["AGENTS.md"]
p2 = []
p3 = ["docs/requirements.md"]
p4 = []
p5 = []
p6 = ["docs/contracts.md"]

[refs]
FR-1 = "docs/requirements.md"

[governance.fitness]
GW-P1-FCIS = ["architecture"]

[concerns.core]
authority = ["docs/contracts.md"]
paths = ["src/**"]
gates = ["test"]

[verification.architecture]
argv = ["node", "architecture.js"]
cwd = "."
timeoutSeconds = 30
inheritEnv = ["PATH"]
materialRefs = []

[verification.test]
argv = ["node", "test.js"]
cwd = "."
timeoutSeconds = 30
inheritEnv = ["PATH"]
materialRefs = []
`);

    const output = bunEval(`
      const p = await import("./src/shell/project.ts");
      const m = await p.loadValidatedProjectManifest(${JSON.stringify(root)});
      const authority = await p.resolveAuthoritySources(${JSON.stringify(root)}, m);
      console.log(JSON.stringify({
        ref: p.resolveAuthorityRef(m, "FR-1"),
        p1: authority.p1,
        concerns: p.resolveSurfaceConcernIds(m, ["src/x.ts"]),
        gates: p.resolveConcernGateIds(m, ["core"]),
        governanceGates: p.resolveGovernanceGateIds(m),
        matches: p.repositoryPatternMatches("src/**", "src/x.ts"),
      }));
    `, process.cwd());
    expect(JSON.parse(output)).toEqual({
      ref: "docs/requirements.md",
      p1: ["AGENTS.md"],
      concerns: ["core"],
      gates: ["test"],
      governanceGates: ["architecture"],
      matches: true,
    });
  });

  it("rejects unresolved manifest refs instead of searching filenames", () => {
    const root = tempDir("order-project-invalid-");
    mkdirSync(join(root, "docs"));
    writeFileSync(join(root, "AGENTS.md"), "# authority\n");
    writeFileSync(join(root, "docs", "other.md"), "# other\n");
    writeFileSync(join(root, "pontivus-order.toml"), `version = 1
projectId = "fixture"

[authority]
p1 = ["AGENTS.md"]
p2 = []
p3 = []
p4 = []
p5 = []
p6 = []

[refs]
FR-1 = "docs/other.md"
`);
    const result = run([
      "bun",
      "--eval",
      `const p=await import("./src/shell/project.ts"); await p.loadValidatedProjectManifest(${JSON.stringify(root)});`,
    ], process.cwd(), { allowFailure: true });
    expect(result.status).not.toBe(0);
  });
});

describe("repository shell", () => {
  it("proves root/baseline, reads committed bytes, captures and exactly replays candidate state", () => {
    const root = tempDir("order-git-");
    const baseline = initGitRepo(root);
    const workspace = join(tempDir("order-workspaces-"), "run-a");
    const replay = join(tempDir("order-replay-"), "run-b");

    const first = bunEval(`
      const r = await import("./src/shell/repository.ts");
      const root = ${JSON.stringify(root)};
      const workspace = ${JSON.stringify(workspace)};
      const baseline = ${JSON.stringify(baseline)};
      await r.proveRepositoryRoot(root);
      const bytes = await r.readCommittedFile(root, baseline, "file.txt");
      await r.createFreshCheckout(root, workspace, baseline);
      await Bun.write(workspace + "/file.txt", "changed\\n");
      await Bun.write(workspace + "/new.txt", "new\\n");
      const agents = await r.enumerateAgentInstructions(workspace);
      const capture = await r.captureCandidate(workspace);
      await r.replayAndVerifyCandidate(root, ${JSON.stringify(replay)}, baseline, capture);
      console.log(JSON.stringify({
        text: new TextDecoder().decode(bytes),
        agents,
        changedPaths: capture.changedPaths,
        patchSha256: capture.patchSha256,
      }));
    `, process.cwd());
    const parsed = JSON.parse(first);
    expect(parsed.text).toBe("baseline\n");
    expect(parsed.agents).toEqual(["AGENTS.md", "nested/AGENTS.md"]);
    expect(parsed.changedPaths).toEqual(["file.txt", "new.txt"]);
    expect(parsed.patchSha256).toMatch(/^sha256:[0-9a-f]{64}$/);
  });

  it("captures tracked deletions in the exact candidate patch", () => {
    const root = tempDir("order-deletion-capture-");
    initGitRepo(root);
    rmSync(join(root, "nested", "AGENTS.md"));
    writeFileSync(join(root, "file.txt"), "changed\n");

    const result = JSON.parse(bunEval(`
      const repo = await import("./src/shell/repository.ts");
      const capture = await repo.captureCandidate(${JSON.stringify(root)});
      console.log(JSON.stringify({
        changedPaths: capture.changedPaths,
        patch: new TextDecoder().decode(capture.patch),
      }));
    `, process.cwd())) as { changedPaths: string[]; patch: string };

    expect(result.changedPaths).toEqual(["file.txt", "nested/AGENTS.md"]);
    expect(result.patch).toContain("deleted file mode 100644");
    expect(result.patch).toContain("b/nested/AGENTS.md");
  });

  it("captures outer-repository files without traversing an untracked nested repository", () => {
    const root = tempDir("order-nested-repository-");
    initGitRepo(root);
    const nested = join(root, "embedded");
    mkdirSync(nested);
    run(["git", "init", "-q"], nested);
    run(["git", "config", "user.name", "Order Test"], nested);
    run(["git", "config", "user.email", "order@example.invalid"], nested);
    writeFileSync(join(nested, "private.txt"), "nested repository material\n");
    run(["git", "add", "."], nested);
    run(["git", "commit", "-qm", "nested baseline"], nested);
    writeFileSync(join(root, "visible.txt"), "outer repository material\n");

    const result = JSON.parse(bunEval(`
      const repo = await import("./src/shell/repository.ts");
      const capture = await repo.captureCandidate(${JSON.stringify(root)});
      console.log(JSON.stringify({
        changedPaths: capture.changedPaths,
        patch: new TextDecoder().decode(capture.patch),
      }));
    `, process.cwd())) as { changedPaths: string[]; patch: string };

    expect(result.changedPaths).toEqual(["visible.txt"]);
    expect(result.patch).toContain("b/visible.txt");
    expect(result.patch).not.toContain("embedded");
  });

  it("does not treat dirty tracked gitlinks as outer-repository file changes", () => {
    const root = tempDir("order-gitlink-");
    initGitRepo(root);
    const nested = join(root, "embedded");
    mkdirSync(nested);
    run(["git", "init", "-q"], nested);
    run(["git", "config", "user.name", "Order Test"], nested);
    run(["git", "config", "user.email", "order@example.invalid"], nested);
    writeFileSync(join(nested, "private.txt"), "nested baseline\n");
    run(["git", "add", "."], nested);
    run(["git", "commit", "-qm", "nested baseline"], nested);
    run(["git", "add", "embedded"], root);
    run(["git", "commit", "-qm", "track nested gitlink"], root);
    writeFileSync(join(nested, "private.txt"), "nested dirty\n");

    const result = JSON.parse(bunEval(`
      const repo = await import("./src/shell/repository.ts");
      const capture = await repo.captureCandidate(${JSON.stringify(root)});
      console.log(JSON.stringify({
        changedPaths: capture.changedPaths,
        patch: new TextDecoder().decode(capture.patch),
      }));
    `, process.cwd())) as { changedPaths: string[]; patch: string };

    expect(result.changedPaths).toEqual([]);
    expect(result.patch).toBe("");
  });

  it("materializes the exact Git-visible STAGE workspace without copying ignored physical state", () => {
    const root = tempDir("order-stage-source-");
    const baseline = initGitRepo(root);
    mkdirSync(join(root, "ignored"), { recursive: true });
    writeFileSync(join(root, ".gitignore"), "ignored/\n");
    run(["git", "add", ".gitignore"], root);
    run(["git", "commit", "-qm", "ignore fixture"], root);
    const currentBaseline = run(["git", "rev-parse", "HEAD"], root).stdout.trim();

    writeFileSync(join(root, "file.txt"), "changed\n");
    writeFileSync(join(root, "visible-untracked.txt"), "visible\n");
    writeFileSync(join(root, "ignored", "ambient.txt"), "must not materialize\n");

    const workspace = join(tempDir("order-stage-workspace-"), "run");
    const result = JSON.parse(bunEval(`
      const repo = await import("./src/shell/repository.ts");
      const fs = await import("node:fs");
      const root = ${JSON.stringify(root)};
      const workspace = ${JSON.stringify(workspace)};
      const patchSha256 = await repo.materializeStageInspectionWorkspace(
        root,
        workspace,
        ${JSON.stringify(currentBaseline)},
      );
      repo.proveWorkspaceEscapeConstraints(workspace);
      const capture = await repo.captureCandidate(workspace);
      console.log(JSON.stringify({
        patchSha256,
        changedPaths: capture.changedPaths,
        tracked: fs.readFileSync(workspace + "/file.txt", "utf8"),
        visible: fs.readFileSync(workspace + "/visible-untracked.txt", "utf8"),
        ignoredExists: fs.existsSync(workspace + "/ignored/ambient.txt"),
      }));
    `, process.cwd()));

    expect(result.patchSha256).toMatch(/^sha256:[0-9a-f]{64}$/);
    expect(result.changedPaths).toEqual(["file.txt", "visible-untracked.txt"]);
    expect(result.tracked).toBe("changed\n");
    expect(result.visible).toBe("visible\n");
    expect(result.ignoredExists).toBe(false);
    expect(run(["git", "status", "--porcelain=v1"], root).stdout).toContain("file.txt");
  });

  it("excludes ignored dependency and arbitrary physical AGENTS.md while preserving tracked ignored-looking material", () => {
    const root = tempDir("order-stage-ignored-agents-");
    initGitRepo(root);
    writeFileSync(join(root, ".gitignore"), "node_modules/\nambient/\n");
    mkdirSync(join(root, "node_modules"), { recursive: true });
    writeFileSync(join(root, "node_modules", "tracked.txt"), "tracked through Git\n");
    run(["git", "add", ".gitignore"], root);
    run(["git", "add", "-f", "node_modules/tracked.txt"], root);
    run(["git", "commit", "-qm", "tracked ignored-looking material"], root);
    const baseline = run(["git", "rev-parse", "HEAD"], root).stdout.trim();

    const dependencyAgents = join(
      root,
      "node_modules",
      ".pnpm",
      "recharts@3.3.0",
      "node_modules",
      "recharts",
      "AGENTS.md",
    );
    mkdirSync(join(dependencyAgents, ".."), { recursive: true });
    writeFileSync(dependencyAgents, "# dependency instruction that must not enter productive context\n");
    const ambientAgents = join(root, "ambient", "vendor", "A", "AGENTS.md");
    mkdirSync(join(ambientAgents, ".."), { recursive: true });
    writeFileSync(ambientAgents, "# arbitrary ignored physical instruction\n");

    const workspace = join(tempDir("order-stage-ignored-agents-workspace-"), "run");
    const output = JSON.parse(bunEval(`
      const fs = await import("node:fs");
      const repo = await import("./src/shell/repository.ts");
      const root = ${JSON.stringify(root)};
      const workspace = ${JSON.stringify(workspace)};
      await repo.materializeStageInspectionWorkspace(
        root,
        workspace,
        ${JSON.stringify(baseline)},
      );
      console.log(JSON.stringify({
        agents: await repo.enumerateAgentInstructions(workspace),
        tracked: fs.readFileSync(workspace + "/node_modules/tracked.txt", "utf8"),
        dependencyAgentsExists: fs.existsSync(
          workspace + "/node_modules/.pnpm/recharts@3.3.0/node_modules/recharts/AGENTS.md",
        ),
        ambientAgentsExists: fs.existsSync(workspace + "/ambient/vendor/A/AGENTS.md"),
      }));
    `, process.cwd())) as {
      agents: string[];
      tracked: string;
      dependencyAgentsExists: boolean;
      ambientAgentsExists: boolean;
    };

    expect(output.agents).toEqual(["AGENTS.md", "nested/AGENTS.md"]);
    expect(output.agents).not.toContain(
      "node_modules/.pnpm/recharts@3.3.0/node_modules/recharts/AGENTS.md",
    );
    expect(output.agents).not.toContain("ambient/vendor/A/AGENTS.md");
    expect(output.tracked).toBe("tracked through Git\n");
    expect(output.dependencyAgentsExists).toBe(false);
    expect(output.ambientAgentsExists).toBe(false);
  });

  it("rejects STAGE materialization from a source HEAD different from the Run baseline", () => {
    const root = tempDir("order-stage-baseline-");
    const baseline = initGitRepo(root);
    writeFileSync(join(root, "file.txt"), "new commit\n");
    run(["git", "add", "file.txt"], root);
    run(["git", "commit", "-qm", "advance source"], root);
    const workspace = join(tempDir("order-stage-workspace-"), "run");

    expect(() => bunEval(`
      const repo = await import("./src/shell/repository.ts");
      await repo.materializeStageInspectionWorkspace(
        ${JSON.stringify(root)},
        ${JSON.stringify(workspace)},
        ${JSON.stringify(baseline)},
      );
    `, process.cwd())).toThrow(/source HEAD does not equal/);
  });

  it("proves workspace symlink containment and rejects AGENTS.md or edit-path symlink redirects", () => {
    const root = tempDir("order-escape-");
    mkdirSync(join(root, "nested"), { recursive: true });
    writeFileSync(join(root, "AGENTS.md"), "# authority\n");
    writeFileSync(join(root, "nested", "target.txt"), "ok\n");
    const outside = tempDir("order-outside-");
    writeFileSync(join(outside, "outside.txt"), "outside\n");

    run(["ln", "-s", "target.txt", "inside-link"], join(root, "nested"));
    expect(() => bunEval(`
      const repo = await import("./src/shell/repository.ts");
      repo.proveWorkspaceEscapeConstraints(${JSON.stringify(root)});
    `, process.cwd())).not.toThrow();

    run(["ln", "-s", join(outside, "outside.txt"), "escape-link"], join(root, "nested"));
    expect(() => bunEval(`
      const repo = await import("./src/shell/repository.ts");
      repo.proveWorkspaceEscapeConstraints(${JSON.stringify(root)});
    `, process.cwd())).toThrow(/symlink escapes/);
    rmSync(join(root, "nested", "escape-link"));

    rmSync(join(root, "AGENTS.md"));
    run(["ln", "-s", "nested/target.txt", "AGENTS.md"], root);
    expect(() => bunEval(`
      const repo = await import("./src/shell/repository.ts");
      repo.proveWorkspaceEscapeConstraints(${JSON.stringify(root)});
    `, process.cwd())).toThrow(/AGENTS.md must be a regular/);
    rmSync(join(root, "AGENTS.md"));
    writeFileSync(join(root, "AGENTS.md"), "# authority\n");

    mkdirSync(join(root, "editable"), { recursive: true });
    run(["ln", "-s", "../nested", "redirect"], join(root, "editable"));
    expect(() => bunEval(`
      const repo = await import("./src/shell/repository.ts");
      repo.proveWorkspaceEscapeConstraints(
        ${JSON.stringify(root)},
        ["editable/redirect/target.txt"],
      );
    `, process.cwd())).toThrow(/edit path traverses a symlink/);
  });

  it("reports and commits only exact governed documentation paths while preserving unrelated index state", () => {
    const root = tempDir("order-doc-git-");
    initGitRepo(root);
    mkdirSync(join(root, "docs"), { recursive: true });
    writeFileSync(join(root, "docs", "tracked.md"), "tracked before\n");
    run(["git", "add", "docs/tracked.md"], root);
    run(["git", "commit", "-qm", "documentation baseline"], root);

    writeFileSync(join(root, "docs", "tracked.md"), "tracked after\n");
    writeFileSync(join(root, "docs", "new.md"), "new document\n");
    writeFileSync(join(root, "file.txt"), "unrelated staged\n");
    run(["git", "add", "file.txt"], root);

    const first = JSON.parse(bunEval(`
      const repo = await import("./src/shell/repository.ts");
      const rt = await import("./src/shell/runtime.ts");
      const root = ${JSON.stringify(root)};
      const status = await repo.inspectDocumentationGit(
        root,
        ["docs/tracked.md", "docs/new.md"],
      );
      const expected = status.paths
        .filter((path) => path.state === "MODIFIED" || path.state === "UNTRACKED")
        .map((path) => ({
          repositoryPath: path.repositoryPath,
          sha256: path.workingTreeSha256,
        }));
      const commit = await repo.commitDocumentationPaths(
        root,
        status.headCommit,
        expected,
        "docs(order): save work_11111111-1111-4111-8111-111111111111 documentation",
      );
      const after = await repo.inspectDocumentationGit(
        root,
        ["docs/tracked.md", "docs/new.md"],
      );
      console.log(JSON.stringify({ status, commit, after }));
    `, process.cwd())) as {
      status: { paths: Array<{ repositoryPath: string; state: string }> };
      commit: string;
      after: { paths: Array<{ repositoryPath: string; state: string }> };
    };

    expect(first.status.paths).toEqual([
      expect.objectContaining({ repositoryPath: "docs/new.md", state: "UNTRACKED" }),
      expect.objectContaining({ repositoryPath: "docs/tracked.md", state: "MODIFIED" }),
    ]);
    expect(first.after.paths.map((path) => path.state)).toEqual([
      "MATCHES_HEAD",
      "MATCHES_HEAD",
    ]);
    expect(run(["git", "diff", "--cached", "--name-only"], root).stdout.trim()).toBe("file.txt");
    expect(run(["git", "show", "HEAD:file.txt"], root).stdout).toBe("baseline\n");

    rmSync(join(root, "docs", "tracked.md"));
    const deletion = JSON.parse(bunEval(`
      const repo = await import("./src/shell/repository.ts");
      const root = ${JSON.stringify(root)};
      const status = await repo.inspectDocumentationGit(root, ["docs/tracked.md"]);
      const commit = await repo.commitDocumentationPaths(
        root,
        status.headCommit,
        [{ repositoryPath: "docs/tracked.md", sha256: null }],
        "docs(order): save work_11111111-1111-4111-8111-111111111111 documentation",
      );
      const after = await repo.inspectDocumentationGit(root, ["docs/tracked.md"]);
      console.log(JSON.stringify({ status, commit, after }));
    `, process.cwd())) as {
      status: { paths: Array<{ state: string }> };
      after: { paths: Array<{ state: string }> };
    };
    expect(deletion.status.paths[0]?.state).toBe("DELETED");
    expect(deletion.after.paths[0]?.state).toBe("MISSING");
    expect(run(["git", "diff", "--cached", "--name-only"], root).stdout.trim()).toBe("file.txt");
  });

  it("fail-closes documentation Git persistence on missing local identity, detached HEAD, and active Git operations", () => {
    const prepare = (prefix: string): string => {
      const root = tempDir(prefix);
      initGitRepo(root);
      mkdirSync(join(root, "docs"), { recursive: true });
      writeFileSync(join(root, "docs", "tracked.md"), "before\n");
      run(["git", "add", "docs/tracked.md"], root);
      run(["git", "commit", "-qm", "documentation baseline"], root);
      writeFileSync(join(root, "docs", "tracked.md"), "after\n");
      return root;
    };

    const attemptCommit = (root: string): {
      readonly status: {
        readonly branch: string | null;
        readonly authorName: string | null;
        readonly authorEmail: string | null;
        readonly operationActive: boolean;
      };
      readonly error: string | null;
    } => JSON.parse(bunEval(`
      const repo = await import("./src/shell/repository.ts");
      const root = ${JSON.stringify(root)};
      const status = await repo.inspectDocumentationGit(root, ["docs/tracked.md"]);
      const path = status.paths[0];
      let error = null;
      try {
        await repo.commitDocumentationPaths(
          root,
          status.headCommit,
          [{ repositoryPath: path.repositoryPath, sha256: path.workingTreeSha256 }],
          "docs(order): adversarial persistence proof",
        );
      } catch (cause) {
        error = cause instanceof Error ? cause.message : String(cause);
      }
      console.log(JSON.stringify({ status, error }));
    `, process.cwd()));

    const identityRoot = prepare("order-doc-git-identity-");
    run(["git", "config", "--local", "--unset", "user.name"], identityRoot);
    run(["git", "config", "--local", "--unset", "user.email"], identityRoot);
    const missingIdentity = attemptCommit(identityRoot);
    expect(missingIdentity.status.authorName).toBeNull();
    expect(missingIdentity.status.authorEmail).toBeNull();
    expect(missingIdentity.error).toBe(
      "documentation commit requires repository-local Git identity",
    );

    const detachedRoot = prepare("order-doc-git-detached-");
    run(["git", "checkout", "--detach", "-q", "HEAD"], detachedRoot);
    const detached = attemptCommit(detachedRoot);
    expect(detached.status.branch).toBeNull();
    expect(detached.error).toBe(
      "documentation commit requires attached local branch",
    );

    const operationRoot = prepare("order-doc-git-operation-");
    writeFileSync(join(operationRoot, ".git", "MERGE_HEAD"), "0".repeat(40) + "\n");
    const operation = attemptCommit(operationRoot);
    expect(operation.status.operationActive).toBe(true);
    expect(operation.error).toBe(
      "documentation commit is blocked by active Git operation",
    );
  });

  it("rejects Git fuzzy offset relocation before adoption and preserves exact bytes", () => {
    const root = tempDir("order-proposal-offset-");
    initGitRepo(root);
    const original = "one\nold\nthree\n";
    writeFileSync(join(root, "proposal.md"), original);
    const patch = "--- a/proposal.md\n+++ b/proposal.md\n@@ -1 +1 @@\n-old\n+new\n";
    const result = bunEval(`
      const r = await import("./src/shell/repository.ts");
      const rt = await import("./src/shell/runtime.ts");
      const fs = await import("node:fs");
      const root = ${JSON.stringify(root)};
      const before = ${JSON.stringify(original)};
      let rejected = false;
      try { await r.adoptProposalPatch(root, "proposal.md", rt.sha256Text(before), ${JSON.stringify(patch)}); }
      catch { rejected = true; }
      console.log(JSON.stringify({ rejected, preserved: fs.readFileSync(root + "/proposal.md", "utf8") === before }));
    `, process.cwd());
    expect(JSON.parse(result)).toMatchObject({ rejected: true, preserved: true });
  });

  it("T03 matches actual Git patches and interrupted replay for exact Markdown bytes and modes", () => {
    const fixtures = [
      { path: "café space.md", before: "\ufeff# H\r\nold\r\nlast", after: "\ufeff# H\r\nnew\r\nlast\n", mode: 0o644, quote: "true" },
      { path: "quoted \"path\".md", before: "# Title\n\n| A | B |\n|---|---|\n| old | 2 |\n\n```ts\nlet x = 1;\n```\n", after: "# Title\n\n| A | B |\n|---|---|\n| new | 2 |\n\n```ts\nlet x = 2;\n```\n", mode: 0o755, quote: "false" },
      { path: "empty-existing.md", before: "", after: "new\n", mode: 0o644, quote: "true" },
      { path: "delete-content.md", before: "remove\n", after: "", mode: 0o644, quote: "true" },
      { path: "new empty.md", before: null, after: "", mode: 0o644, quote: "true" },
      { path: "new café.md", before: null, after: "new without LF", mode: 0o644, quote: "false" },
    ] as const;
    for (const fixture of fixtures) {
      const root = tempDir("order-proposal-git-parity-");
      initGitRepo(root);
      run(["git", "config", "core.quotePath", fixture.quote], root);
      const target = join(root, fixture.path);
      if (fixture.before !== null) {
        writeFileSync(target, fixture.before, {mode: fixture.mode});
        run(["git", "add", "--", fixture.path], root);
        run(["git", "commit", "-qm", "exact base"], root);
      }
      writeFileSync(target, fixture.after, {mode: fixture.mode});
      const diff = fixture.before === null
        ? run(["git", "diff", "--no-index", "--binary", "--", "/dev/null", fixture.path], root, {allowFailure: true})
        : run(["git", "diff", "--binary", "--no-ext-diff", "--no-textconv", "--", fixture.path], root);
      expect(diff.status).toBe(fixture.before === null ? 1 : 0);
      expect(diff.stdout.length).toBeGreaterThan(0);
      if (fixture.before === null) rmSync(target);
      else writeFileSync(target, fixture.before);
      const result = JSON.parse(bunEval(`
        const r = await import("./src/shell/repository.ts");
        const rt = await import("./src/shell/runtime.ts");
        const core = await import("./src/core/markdown-proposal.ts");
        const fs = await import("node:fs");
        const root = ${JSON.stringify(root)}, path = ${JSON.stringify(fixture.path)};
        const before = ${JSON.stringify(fixture.before)}, after = ${JSON.stringify(fixture.after)};
        const patch = ${JSON.stringify(diff.stdout)};
        const base = before === null ? null : rt.sha256Text(before);
        const bytes = r.readProposalBase(root, path, base);
        const exact = core.interpretMarkdownProposal(path, base, bytes, patch);
        if (exact.kind !== "success") throw new Error(exact.reason);
        const encoder = new TextEncoder();
        const reconstruct = (excluded) => encoder.encode(exact.runs.filter(run => run.kind !== excluded).map(run => run.text).join(""));
        const expected = encoder.encode(after);
        if (!rt.byteEqual(exact.postimage, expected) ||
            !rt.byteEqual(reconstruct("removed"), expected) ||
            !rt.byteEqual(reconstruct("added"), bytes ?? encoder.encode(""))) throw new Error("roundtrip mismatch");
        await r.verifyProposalPatchAdoption(root, path, base, patch);
        if (before === null ? fs.existsSync(root + "/" + path) : fs.readFileSync(root + "/" + path, "utf8") !== before)
          throw new Error("verification mutated live base");
        const adopted = await r.adoptProposalPatch(root, path, base, patch);
        const replayed = await r.adoptProposalPatch(root, path, base, patch, true);
        console.log(JSON.stringify({adopted, replayed, bytes: fs.readFileSync(root + "/" + path, "utf8"), mode: fs.statSync(root + "/" + path).mode & 0o111}));
      `, process.cwd()));
      expect(result.adopted).toBe(result.replayed);
      expect(result.bytes).toBe(fixture.after);
      expect(result.mode).toBe(fixture.mode & 0o111);
    }
  });

  it("adopts exactly one proposal target and rejects symlink targets", () => {
    const root = tempDir("order-adopt-");
    initGitRepo(root);
    writeFileSync(join(root, "proposal.md"), "hello\n");
    const diff = run(["git", "diff", "--no-index", "--binary", "--", "/dev/null", "proposal.md"], root, {
      allowFailure: true,
    }).stdout;
    rmSync(join(root, "proposal.md"));

    const output = bunEval(`
      const r = await import("./src/shell/repository.ts");
      const result = await r.adoptProposalPatch(
        ${JSON.stringify(root)},
        "proposal.md",
        null,
        ${JSON.stringify(diff)}
      );
      console.log(JSON.stringify({ result }));
    `, process.cwd());
    const adoptedHash = JSON.parse(output).result as string;
    expect(adoptedHash).toMatch(/^sha256:[0-9a-f]{64}$/);
    expect(readFileSync(join(root, "proposal.md"), "utf8")).toBe("hello\n");

    const reconciled = bunEval(`
      const r = await import("./src/shell/repository.ts");
      const result = await r.adoptProposalPatch(
        ${JSON.stringify(root)},
        "proposal.md",
        null,
        ${JSON.stringify(diff)},
        true
      );
      console.log(JSON.stringify({ result }));
    `, process.cwd());
    expect(JSON.parse(reconciled).result).toBe(adoptedHash);
    expect(readFileSync(join(root, "proposal.md"), "utf8")).toBe("hello\n");

    writeFileSync(join(root, "outside.md"), "outside\n");
    symlinkSync(join(root, "outside.md"), join(root, "link.md"));
    const result = run([
      "bun",
      "--eval",
      `const r=await import("./src/shell/repository.ts"); await r.adoptProposalPatch(${JSON.stringify(root)}, "link.md", null, "");`,
    ], process.cwd(), { allowFailure: true });
    expect(result.status).not.toBe(0);
  });
});


describe("guarded Markdown and WorkItem source shell", () => {
  it("preserves mode and makes a second write with the same old hash stale", () => {
    const root = tempDir("order-file-write-");
    const target = join(root, "document.md");
    writeFileSync(target, "before\n", { mode: 0o640 });

    const output = bunEval(`
      const w = await import("./src/shell/file-write.ts");
      const rt = await import("./src/shell/runtime.ts");
      const fs = await import("node:fs");
      const target = ${JSON.stringify(target)};
      const oldHash = rt.sha256(new TextEncoder().encode("before\\n"));
      const first = w.replaceRegularFileExpectedHash(
        target,
        oldHash,
        new TextEncoder().encode("after\\n"),
      );
      const second = w.replaceRegularFileExpectedHash(
        target,
        oldHash,
        new TextEncoder().encode("should-not-win\\n"),
      );
      console.log(JSON.stringify({
        first,
        second,
        text: fs.readFileSync(target, "utf8"),
        temporary: fs.readdirSync(${JSON.stringify(root)})
          .filter((name) => name.startsWith(".order-write-")),
      }));
    `, process.cwd());

    const parsed = JSON.parse(output) as {
      first: { tag: string; sha256: string };
      second: { tag: string; currentSha256: string };
      text: string;
      temporary: string[];
    };
    expect(parsed.first.tag).toBe("UPDATED");
    expect(parsed.second).toEqual({
      tag: "STALE",
      currentSha256: parsed.first.sha256,
    });
    expect(parsed.text).toBe("after\n");
    expect(parsed.temporary).toEqual([]);
    expect(statSync(target).mode & 0o777).toBe(0o640);
  });

  it("never overwrites an existing final path during exclusive creation", () => {
    const root = tempDir("order-file-create-exclusive-");
    const target = join(root, "existing.md");
    writeFileSync(target, "existing\n");

    const output = bunEval(`
      const w = await import("./src/shell/file-write.ts");
      const fs = await import("node:fs");
      let rejected = false;
      try {
        w.createRegularFileExclusive(
          ${JSON.stringify(target)},
          new TextEncoder().encode("replacement\\n"),
        );
      } catch {
        rejected = true;
      }
      console.log(JSON.stringify({
        rejected,
        text: fs.readFileSync(${JSON.stringify(target)}, "utf8"),
      }));
    `, process.cwd());

    expect(JSON.parse(output)).toEqual({
      rejected: true,
      text: "existing\n",
    });
  });

  it("refuses to normalize invalid current lifecycle Markdown during replacement", () => {
    const root = tempDir("order-invalid-markdown-");
    initGitRepo(root);
    const target = join(root, "invalid.md");
    writeFileSync(target, "line one\r\nline two\r\n");

    const output = bunEval(`
      const repo = await import("./src/shell/repository.ts");
      const rt = await import("./src/shell/runtime.ts");
      const fs = await import("node:fs");
      const before = new Uint8Array(fs.readFileSync(${JSON.stringify(target)}));
      let rejected = false;
      try {
        repo.replaceWorkingTreeMarkdown(
          ${JSON.stringify(root)},
          "invalid.md",
          rt.sha256(before),
          "replacement\\n",
        );
      } catch {
        rejected = true;
      }
      console.log(JSON.stringify({
        rejected,
        unchanged: Buffer.from(fs.readFileSync(${JSON.stringify(target)})).equals(Buffer.from(before)),
      }));
    `, process.cwd());

    expect(JSON.parse(output)).toEqual({
      rejected: true,
      unchanged: true,
    });
  });

  it("creates and scans only canonical Markdown sources while ignoring symlink and temp entries", () => {
    const root = tempDir("order-source-shell-");
    const outside = tempDir("order-source-outside-");
    writeFileSync(join(outside, "outside.md"), "not a WorkItem\n");
    symlinkSync(join(outside, "outside.md"), join(root, "linked.md"));
    writeFileSync(join(root, ".order-write-fixture.tmp"), "temporary\n");

    const output = bunEval(`
      const core = await import("./src/core/work-item-source.ts");
      const shell = await import("./src/shell/work-item-source.ts");
      const id = "work_11111111-1111-4111-8111-111111111111";
      const markdown = core.renderWorkItemSourceMarkdown({
        formatVersion: 1,
        id,
        projectId: "fixture",
        concernIds: ["core"],
        schemaId: "change-v1",
      }, "Portable source");
      const created = shell.createWorkItemSourceFile(
        ${JSON.stringify(root)},
        "docs/order/work-items",
        id,
        markdown,
      );
      const scanned = shell.scanWorkItemSources(
        ${JSON.stringify(root)},
        "fixture",
        "docs/order/work-items",
      );
      console.log(JSON.stringify({
        created,
        paths: scanned.sources.map((source) => source.path),
        diagnostics: scanned.diagnostics,
      }));
    `, process.cwd());

    const parsed = JSON.parse(output) as {
      created: { path: string; sha256: string };
      paths: string[];
      diagnostics: unknown[];
    };
    expect(parsed.created.path).toBe(
      "docs/order/work-items/work_11111111-1111-4111-8111-111111111111/work-request.md",
    );
    expect(parsed.created.sha256).toMatch(/^sha256:[0-9a-f]{64}$/);
    expect(parsed.paths).toEqual([parsed.created.path]);
    expect(parsed.diagnostics).toEqual([]);
  });

  it("creates, reads and removes only the exact repository archive marker", () => {
    const root = tempDir("order-archive-marker-");
    const id = "work_11111111-1111-4111-8111-111111111111";
    mkdirSync(join(root, "docs", "order", "work-items", id), { recursive: true });

    const output = bunEval(
      'const shell = await import("./src/shell/work-item-source.ts");' +
      'const root = ' + JSON.stringify(root) + ';' +
      'const id = ' + JSON.stringify(id) + ';' +
      'const before = shell.readWorkItemArchived(root, "docs/order/work-items", id);' +
      'shell.setWorkItemArchivedFile(root, "docs/order/work-items", id, true);' +
      'const afterArchive = shell.readWorkItemArchived(root, "docs/order/work-items", id);' +
      'shell.setWorkItemArchivedFile(root, "docs/order/work-items", id, false);' +
      'const afterRestore = shell.readWorkItemArchived(root, "docs/order/work-items", id);' +
      'console.log(JSON.stringify({ before, afterArchive, afterRestore }));',
      process.cwd(),
    );

    expect(JSON.parse(output)).toEqual({
      before: false,
      afterArchive: true,
      afterRestore: false,
    });

    const marker = join(root, "docs", "order", "work-items", id, ".order-archived");
    writeFileSync(marker, "wrong\n");
    expect(() => bunEval(
      'const shell = await import("./src/shell/work-item-source.ts");' +
      'shell.readWorkItemArchived(' + JSON.stringify(root) + ', "docs/order/work-items", ' + JSON.stringify(id) + ');' +
      'console.log("never");',
      process.cwd(),
    )).toThrow();
  });

  it("classifies an unknown source schema with the canonical UNSUPPORTED_SCHEMA diagnostic", () => {
    const root = tempDir("order-source-unsupported-schema-");
    const id = "work_11111111-1111-4111-8111-111111111111";
    const sourceDir = join(root, "docs", "order", "work-items", id);
    mkdirSync(sourceDir, { recursive: true });
    writeFileSync(
      join(sourceDir, "work-request.md"),
      [
        "---",
        JSON.stringify({
          formatVersion: 1,
          id,
          projectId: "fixture",
          concernIds: [],
          schemaId: "future-v2",
        }, null, 2),
        "---",
        "# unsupported",
        "",
      ].join("\n"),
    );

    const output = bunEval(`
      const shell = await import("./src/shell/work-item-source.ts");
      const scanned = shell.scanWorkItemSources(
        ${JSON.stringify(root)},
        "fixture",
        "docs/order/work-items",
      );
      console.log(JSON.stringify({
        sources: scanned.sources.length,
        diagnostics: scanned.diagnostics,
      }));
    `, process.cwd());

    const parsed = JSON.parse(output) as {
      sources: number;
      diagnostics: { code: string; path: string | null }[];
    };
    expect(parsed.sources).toBe(0);
    expect(parsed.diagnostics).toEqual([
      expect.objectContaining({
        code: "UNSUPPORTED_SCHEMA",
        projectId: "fixture",
        path: "docs/order/work-items/work_11111111-1111-4111-8111-111111111111/work-request.md",
      }),
    ]);
  });

  it("rejects direct source escape, symlink and non-regular paths", () => {
    const root = tempDir("order-source-boundary-");
    const outside = tempDir("order-source-boundary-outside-");
    writeFileSync(join(outside, "outside.md"), "outside\n");
    symlinkSync(join(outside, "outside.md"), join(root, "link.md"));
    mkdirSync(join(root, "directory.md"));

    const output = bunEval(`
      const shell = await import("./src/shell/work-item-source.ts");
      const attempts = {};
      for (const [key, path] of [
        ["escape", "../outside.md"],
        ["symlink", "link.md"],
        ["directory", "directory.md"],
      ]) {
        try {
          shell.readWorkItemSource(${JSON.stringify(root)}, path);
          attempts[key] = false;
        } catch {
          attempts[key] = true;
        }
      }
      console.log(JSON.stringify(attempts));
    `, process.cwd());

    expect(JSON.parse(output)).toEqual({
      escape: true,
      symlink: true,
      directory: true,
    });
  });
});
