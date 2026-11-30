import { describe, expect, it } from "vitest";

import {
  bunEval,
  createRepository,
  fixturePlan,
  seedSignoffScript,
  tempDir,
  registerDaemonCleanup,
} from "./daemon-support.ts";

registerDaemonCleanup();

describe("daemon control plane", () => {
  it("admits only authenticated canonical loopback readiness in the installed setup owner", () => {
    const state = tempDir("order-installer-readiness-");
    const result = bunEval(`
      const setup = await import("./src/shell/setup.ts");
      const runtime = await import("./src/shell/runtime.ts");
      const token = runtime.loadOrCreateDaemonToken(${JSON.stringify(state)});
      let body = { ready: true, blockers: [] };
      let status = 200;
      let redirected = false;
      let authenticated = true;
      const server = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch(request) {
        authenticated &&= request.method === "GET" &&
          new URL(request.url).pathname === "/api/settings/readiness" &&
          request.headers.get("authorization") === "Bearer " + token;
        if (redirected) return Response.redirect("http://127.0.0.1:" + server.port + "/unexpected");
        return Response.json(body, { status });
      } });
      const env = { ...process.env, PONTIVUS_ORDER_STATE_ROOT: ${JSON.stringify(state)},
        PONTIVUS_ORDER_BIND: "127.0.0.1:" + server.port };
      const failures = [];
      const reject = async (environment = env) => {
        try { await setup.requireFreshInstallerReadiness(environment); failures.push(null); }
        catch (error) { failures.push(String(error)); }
      };
      try {
        await setup.requireFreshInstallerReadiness(env);
        body = { ready: false, blockers: ["OPENCODE_ACCOUNT_REQUIRED"] };
        await reject();
        body = { ready: true, blockers: ["MODEL_INVALID"] };
        await reject();
        body = { ready: true, blockers: [], secret: token };
        await reject();
        status = 503;
        await reject();
        status = 200;
        redirected = true;
        await reject();
        redirected = false;
        await reject({ ...env, PONTIVUS_ORDER_BIND: "example.com:7347" });
        await reject({ ...env, PONTIVUS_ORDER_BIND: "127.0.0.1:7347/extra" });
        let report = "";
        await setup.reportEstablishedInstallerReadiness(env, (line) => report += line);
        console.log(JSON.stringify({ failures, authenticated, report, leaked: JSON.stringify(failures).includes(token) || report.includes(token) }));
      } finally { server.stop(true); }
    `) as { failures: (string | null)[]; authenticated: boolean; report: string; leaked: boolean };
    expect(result.authenticated).toBe(true);
    expect(result.failures).toHaveLength(7);
    expect(result.failures.every((failure) => failure !== null)).toBe(true);
    expect(result.failures[0]).toContain("OPENCODE_ACCOUNT_REQUIRED");
    expect(result.report).toContain("could not be confirmed");
    expect(result.leaked).toBe(false);
  }, 180_000);

  it("observes only the exact prospective conformed closure without persisting an Approval", () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-prospective-closure-");
    const output = bunEval(seedSignoffScript(repository, state, `
      const changes = () => database.query("SELECT total_changes() AS n").get().n;
      const before = changes();
      const prospective = await coord.computeSignoffPackage(runtime, work);
      const members = await coord.observeSignoffPackageArtifacts(runtime, work, prospective.packageHash);
      const again = await coord.observeSignoffPackageArtifacts(runtime, work, prospective.packageHash);
      let mismatch = false;
      try { await coord.observeSignoffPackageArtifacts(runtime, work, rt.sha256Text("other package")); }
      catch (error) { mismatch = String(error).includes("identity changed"); }
      const proof = {
        ids: members.map(member => member.id).sort(),
        expected: [...new Set([outputs.R3.id, ...authority.dependencyClosure(runtime, outputs.R3.id)])].sort(),
        hasPlan: members.some(member => member.id === outputs.PLAN.id),
        same: JSON.stringify(members) === JSON.stringify(again),
        mismatch,
        observational: before === changes(),
      };
    `) + `
      const beforeSignedRead = changes();
      let unavailableAfterApproval = false;
      try { await coord.observeSignoffPackageArtifacts(runtime, work, prospective.packageHash); }
      catch { unavailableAfterApproval = true; }
      console.log(JSON.stringify({...proof, unavailableAfterApproval, signedReadObservational: beforeSignedRead === changes()}));
      database.close();
    `) as {ids:string[];expected:string[];hasPlan:boolean;same:boolean;mismatch:boolean;observational:boolean;unavailableAfterApproval:boolean;signedReadObservational:boolean};
    expect(output.ids).toEqual(output.expected);
    expect(output.hasPlan).toBe(true);
    expect(output.same).toBe(true);
    expect(output.mismatch).toBe(true);
    expect(output.observational).toBe(true);
    expect(output.unavailableAfterApproval).toBe(true);
    expect(output.signedReadObservational).toBe(true);
  }, 180_000);

  it("observes exact Approval identity, immutable membership and successful final task aggregate", () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-approval-observation-");
    const output = bunEval(seedSignoffScript(repository, state) + `
      const current = await coord.observeCurrentApproval(runtime, work);
      const history = coord.observeApprovalHistory(runtime, work);
      const members = await coord.observeApprovalArtifacts(runtime, work, approval.id);
      sql.updateWorkItemLifecycle(database, work, { stage: "PLAN", status: "ACTIVE", outcome: null });
      const returned = await coord.observeCurrentApproval(runtime, work);
      sql.updateWorkItemLifecycle(database, work, { stage: "COMPLETE", status: "COMPLETE", outcome: "ALREADY_SATISFIED" });
      let missing = false;
      try { await coord.observeCurrentApproval(runtime, work); } catch { missing = true; }
      database.query("UPDATE executionTasks SET state = 'ALREADY_SATISFIED' WHERE approvalId = ?1").run(approval.id);
      const final = await coord.observeCurrentApproval(runtime, work);
      const terminalRun = () => {
        const run = runStore.insertRun(runtime, {
          id: rt.newRunId(), workItemId: work, executionTaskId: null,
          stage: "R1", role: "STAGE", mode: "INTERACTIVE", triggerEventId: null,
          status: "COMPLETED", attempt: runStore.nextAttempt(runtime, work, "R1", null),
          baselineCommit: baseline, contextHash: rt.sha256Text("terminal-r1"),
          providerSessionId: null, terminalClassification: null, startedAt: timestamp, endedAt: timestamp,
        });
        runStore.appendRunEvent(runtime, run.id, {
          tag: "STAGE_COMPLETED", completion: { stage: "R1", outcome: "ALREADY_SATISFIED" },
          artifactRefIds: [outputs.R1.id],
        });
        runStore.appendRunEvent(runtime, run.id, {
          tag: "CONFORMANCE_PASSED", stage: "R1", outputArtifactRefIds: [outputs.R1.id],
          contextHash: run.contextHash, evidence: [],
        });
      };
      terminalRun();
      const terminal = await coord.observeCurrentApproval(runtime, work);
      const retainedHistory = coord.observeApprovalHistory(runtime, work).map((value) => value.id);
      terminalRun();
      let ambiguous = false;
      try { await coord.observeCurrentApproval(runtime, work); } catch { ambiguous = true; }
      console.log(JSON.stringify({
        current: current?.id, approval: approval.id, history: history.map((value) => value.id),
        roots: members.some((value) => value.id === approval.planArtifactRefId) &&
          members.some((value) => value.id === approval.r3ArtifactRefId),
        returned, missing, final: final?.id, terminal, retainedHistory, ambiguous,
      }));
      database.close();
    `) as { current: string; approval: string; history: string[]; roots: boolean; returned: null; missing: boolean; final: string; terminal: null; retainedHistory: string[]; ambiguous: boolean };
    expect(output.current).toBe(output.approval);
    expect(output.history).toEqual([output.approval]);
    expect(output.roots).toBe(true);
    expect(output.returned).toBeNull();
    expect(output.missing).toBe(true);
    expect(output.final).toBe(output.approval);
    expect(output.terminal).toBeNull();
    expect(output.retainedHistory).toEqual([output.approval]);
    expect(output.ambiguous).toBe(true);
  }, 180_000);

  it("resolves an exact signed task criterion observationally even after live authority drift", () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-signed-criterion-");
    const ref = "GW-FR-098-READINESS-AUTHORITY-TOPOLOGY-REVIEW";
    const plan = fixturePlan.replace('"acceptanceRefs":[]', '"acceptanceRefs":["' + ref + '"]');
    const output = bunEval(seedSignoffScript(repository, state, "", "human", "change-v1", plan) + `
      const fs = await import("node:fs");
      const server = await import("./src/daemon/server.ts");
      const ref = ${JSON.stringify(ref)};
      const tasks = await coord.listExecutionTasks(runtime, work);
      const task = tasks[0];
      const changes = () => database.query("SELECT total_changes() AS n").get().n;
      const before = changes();
      const full = await coord.observeApprovalArtifacts(runtime, work, approval.id);
      const exact = await coord.observeApprovalArtifacts(runtime, work, approval.id, task.id, ref);
      const denied = async (id, key) => {
        try { await coord.observeApprovalArtifacts(runtime, work, approval.id, id, key); return null; }
        catch (error) { return server.classifyHttpFailure(error).code; }
      };
      const absent = await denied("task_00000000-0000-4000-8000-000000000000", ref);
      const unsigned = await denied(task.id, "GW-DOC-WORK-LIFECYCLE-V1");
      const noWrites = changes() === before;
      sql.updateWorkItemLifecycle(database, work, { stage: "PLAN", status: "ACTIVE", outcome: null });
      const manifest = repositoryRoot + "/pontivus-order.toml";
      fs.writeFileSync(manifest, fs.readFileSync(manifest, "utf8").replace(ref+' = "AGENTS.md"', ref+' = "docs/r2.md"'));
      fs.appendFileSync(repositoryRoot + "/AGENTS.md", "\\nlive drift\\n");
      const historicalBefore = changes();
      const historical = await coord.observeApprovalArtifacts(runtime, work, approval.id, task.id, ref);
      console.log(JSON.stringify({
        length: exact.length, exact: exact[0], member: full.find(x => x.id === exact[0]?.id),
        absent, unsigned, noWrites, historical, historicalNoWrites: changes() === historicalBefore,
        sameFull: JSON.stringify(await coord.observeApprovalArtifacts(runtime, work, approval.id)) === JSON.stringify(full),
      }));
      database.close();
    `) as { length: number; exact: { repositoryPath: string }; member: unknown; absent: string; unsigned: string; noWrites: boolean; historical: unknown[]; historicalNoWrites: boolean; sameFull: boolean };
    expect(output.length).toBe(1);
    expect(output.exact.repositoryPath).toBe("AGENTS.md");
    expect(output.exact).toEqual(output.member);
    expect(output.absent).toBe("NOT_FOUND");
    expect(output.unsigned).toBe("CURRENT_STATE_CONFLICT");
    expect(output.noWrites && output.historicalNoWrites && output.sameFull).toBe(true);
    expect(output.historical).toEqual([output.exact]);
  }, 180_000);

  it("rejects missing or injected signed closure membership without mutating observations", () => {
    const repository = createRepository();
    const state = tempDir("order-daemon-signed-membership-");
    const output = bunEval(seedSignoffScript(repository, state) + `
      const fs = await import("node:fs");
      const members = await coord.observeApprovalArtifacts(runtime, work, approval.id);
      const material = members.find(member => member.role === "VERIFICATION_MATERIAL");
      if (!material) throw new Error("fixture signed verification material missing");
      const edges = database.query("SELECT artifactRefId, dependsOnArtifactRefId FROM artifactDependencies WHERE dependsOnArtifactRefId=?1").all(material.id);
      if (edges.length === 0) throw new Error("fixture signed dependency missing");
      database.query("DELETE FROM artifactDependencies WHERE dependsOnArtifactRefId=?1").run(material.id);
      const changes = () => database.query("SELECT total_changes() AS n").get().n;
      const rejection = async (id = work) => {
        const before = changes();
        let error = null;
        try { await coord.observeApprovalArtifacts(runtime, id, approval.id); }
        catch (failure) { error = String(failure); }
        return { error, observational: changes() === before };
      };
      const missing = await rejection();
      for (const edge of edges) sql.storeArtifactDependency(database, edge.artifactRefId, edge.dependsOnArtifactRefId);
      const extra = await authority.currentFileArtifact(runtime, coord.getWorkItem(runtime, work), "src/target.ts", "GOVERNANCE", "P1");
      sql.storeArtifactDependency(database, approval.r3ArtifactRefId, extra.id);
      const injected = await rejection();
      database.query("DELETE FROM artifactDependencies WHERE artifactRefId=?1 AND dependsOnArtifactRefId=?2")
        .run(approval.r3ArtifactRefId, extra.id);
      const other = await coord.createWorkItem(runtime, {
        projectId: "fixture", schemaId: "change-v1", title: "other work", concernIds: [],
      });
      const foreign = await rejection(other.id);
      sql.updateWorkItemLifecycle(database, work, { stage: "PLAN", status: "ACTIVE", outcome: null });
      fs.appendFileSync(repositoryRoot + "/AGENTS.md", "\\nchanged working authority\\n");
      const before = changes();
      const historical = await coord.observeApprovalArtifacts(runtime, work, approval.id);
      const current = await coord.observeCurrentApproval(runtime, work);
      const unchanged = changes() === before;
      console.log(JSON.stringify({ missing, injected, foreign, current, unchanged,
        sameMembership: JSON.stringify(historical.map(member => member.id).sort()) ===
          JSON.stringify(members.map(member => member.id).sort()),
        stage: coord.getWorkItem(runtime, work).stage }));
      database.close();
    `) as {
      missing: { error: string | null; observational: boolean };
      injected: { error: string | null; observational: boolean };
      foreign: { error: string | null; observational: boolean };
      current: null; unchanged: boolean; sameMembership: boolean; stage: string;
    };
    expect(output.missing.error).toContain("signed package hash");
    expect(output.injected.error).toContain("signed package hash");
    expect(output.foreign.error).toContain("Approval does not exist for WorkItem");
    expect(output.missing.observational && output.injected.observational && output.foreign.observational).toBe(true);
    expect(output.current).toBeNull();
    expect(output.unchanged && output.sameMembership).toBe(true);
    expect(output.stage).toBe("PLAN");
  }, 180_000);

  it("labels configured STAGE reference roots as read-only non-authoritative context", async () => {
    const repository = createRepository();
    const sourceMarkdown = `---
{
  "formatVersion": 1,
  "id": "work_11111111-1111-4111-8111-111111111111",
  "projectId": "fixture",
  "concernIds": [],
  "schemaId": "change-v1"
}
---
# reference roots

## Requested outcome

## Current context

## Constraints/non-goals

## Evidence/references
`;
    const output = bunEval(`
      const stage = await import("./src/daemon/stage.ts");
      const prompt = await stage.stagePrompt(
        {
          id: "work_11111111-1111-4111-8111-111111111111",
          projectId: "fixture",
          repositoryRoot: ${JSON.stringify(repository)},
          title: "reference roots",
          origin: "test",
          schemaId: "change-v1",
          sourcePath: "docs/order/work-items/work_11111111-1111-4111-8111-111111111111/work-request.md",
          sourceSha256: "sha256:" + "a".repeat(64),
          derivedFromWorkItemId: null,
          stage: "R1",
          status: "ACTIVE",
          outcome: null,
          concernIds: [],
          createdAt: "2026-11-11T04:00:00.000Z",
        },
        "R1",
        {
          source: {
            path: "docs/order/work-items/work_11111111-1111-4111-8111-111111111111/work-request.md",
            sha256: "sha256:" + "a".repeat(64),
            metadata: {
              formatVersion: 1,
              id: "work_11111111-1111-4111-8111-111111111111",
              projectId: "fixture",
              concernIds: [],
              schemaId: "change-v1",
            },
            markdown: ${JSON.stringify(sourceMarkdown)},
          },
          authority: {
            layers: [],
            inheritedDefaultRuleIds: [],
            overrides: [],
            extensions: [],
            fitnessGateIdsByDefaultRuleId: [],
            fitnessGateIds: [],
            authorityRefs: [],
          },
          artifacts: [],
          p1Paths: [],
          contextHash: "sha256:" + "a".repeat(64),
        },
        [],
        ["/home/test/reference"],
      );
      console.log(JSON.stringify(prompt));
    `) as string;

    expect(output).toContain("Configured external reference roots (read-only, non-authoritative):");
    expect(output).toContain("/home/test/reference");
    expect(output).toContain("They are not project authority");
  });

  it("accepts only the fixed CLI grammar and loopback bind grammar", () => {
    const output = bunEval(`
      const cli = await import("./src/cli.ts");
      const server = await import("./src/daemon/server.ts");
      const stdout = [];
      const stderr = [];
      const invalid = await cli.runCli(["signoff"], process.env, (x) => stdout.push(x), (x) => stderr.push(x));
      const incomplete = await cli.runCli(["provider", "login"], process.env, (x) => stdout.push(x), (x) => stderr.push(x));
      let nonLoopbackRejected = false;
      try { server.resolveDaemonBind("0.0.0.0:7347"); } catch { nonLoopbackRejected = true; }
      console.log(JSON.stringify({
        invalid,
        incomplete,
        stderr,
        ipv4: server.resolveDaemonBind("127.0.0.1:7347"),
        ipv6: server.resolveDaemonBind("[::1]:7347"),
        nonLoopbackRejected,
      }));
    `) as {
      invalid: number;
      incomplete: number;
      stderr: string[];
      nonLoopbackRejected: boolean;
      ipv4: { hostname: string; port: number };
      ipv6: { hostname: string; port: number };
    };

    expect(output.invalid).toBe(2);
    expect(output.incomplete).toBe(2);
    expect(output.stderr).toHaveLength(2);
    expect(output.ipv4).toMatchObject({ hostname: "127.0.0.1", port: 7347 });
    expect(output.ipv6).toMatchObject({ hostname: "::1", port: 7347 });
    expect(output.nonLoopbackRejected).toBe(true);
  });
});
