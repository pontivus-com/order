/**
 * Bun-only scenario child for the VT-X shell family. Every value printed as
 * JSON is a canonical fact, id, status or byte projection read back from the
 * production shell/core modules; no runtime, database handle or provider
 * object crosses the process boundary. The Node-hosted vitest parent keeps the
 * case identities, the fixture setup and every assertion, while this module
 * performs the real Git, repository, shell and guarded file-write effects in
 * one Bun process.
 *
 * Functions that historically lived in one umbrella module are imported here
 * from their current semantic owners (documentation-git, candidate-workspace,
 * proposal-patch); the production paths stay the single source of truth.
 */
import { existsSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import {
  applicableOrderSource,
  mandatoryOrderInstallationRefs,
  mandatoryOrderRuntimeRefs,
  orderAuthoritySelectors,
  selectOrderAuthorityRanges,
} from "../src/core/authority-selection.ts";
import { defaultRuleIds } from "../src/core/contracts.ts";
import type { ArtifactRef, OrderAuthorityCatalog, WorkItemSourceMetadata } from "../src/core/contracts.ts";
import { interpretMarkdownProposal } from "../src/core/markdown-proposal.ts";
import { pinnedOrderAuthoringRefs, renderWorkItemSourceMarkdown } from "../src/core/work-item-source.ts";
import { readArtifactBytes, retainOrderAuthority } from "../src/shell/authority-bytes.ts";
import {
  captureCandidate,
  materializeStageInspectionWorkspace,
  proveWorkspaceEscapeConstraints,
  replayAndVerifyCandidate,
} from "../src/shell/candidate-workspace.ts";
import { captureInstallerConfigSnapshot, readOrderConfigState } from "../src/shell/config.ts";
import {
  commitDocumentationPaths,
  inspectDocumentationGit,
  repairRepositoryLocalIdentity,
  repositoryLocalIdentity,
  restoreRepositoryLocalIdentity,
} from "../src/shell/documentation-git.ts";
import { createRegularFileExclusive, replaceRegularFileExpectedHash } from "../src/shell/file-write.ts";
import {
  loadValidatedProjectManifest,
  parseProjectManifestText,
  prepareProjectRootForInstall,
  repositoryPatternMatches,
  resolveAuthorityRef,
  resolveAuthoritySources,
  resolveConcernGateIds,
  resolveGovernanceGateIds,
  resolveSurfaceConcernIds,
} from "../src/shell/project.ts";
import { adoptProposalPatch, readProposalBase, verifyProposalPatchAdoption } from "../src/shell/proposal-patch.ts";
import {
  createFreshCheckout,
  enumerateAgentInstructions,
  proveRepositoryRoot,
  readCommittedFile,
  replaceWorkingTreeMarkdown,
} from "../src/shell/repository.ts";
import { byteEqual, newRunEventId, sha256, sha256Text } from "../src/shell/runtime.ts";
import { runInstallerGuidedSetup } from "../src/shell/setup.ts";
import {
  createWorkItemSourceFile,
  readWorkItemArchived,
  readWorkItemSource,
  scanWorkItemSources,
  setWorkItemArchivedFile,
} from "../src/shell/work-item-source.ts";

type ScenarioArgs = readonly string[];

const requireArg = (args: ScenarioArgs, index: number): string => {
  const value = args[index];
  if (value === undefined) throw new TypeError(`missing scenario argument ${index}`);
  return value;
};

// The durable intent is derived from the real exact-verification proof, never
// hand-written: its git mode and postimage hash are the values the production
// adoption contract binds to.
const proposalAdoptionIntent = (
  verified: Awaited<ReturnType<typeof verifyProposalPatchAdoption>>,
): Parameters<typeof adoptProposalPatch>[4] => ({
  id: newRunEventId(),
  event: {
    tag: "ARTIFACT_PROPOSAL_ADOPTION_REQUESTED",
    proposalEventId: newRunEventId(),
    baseGitMode: verified.baseGitMode,
    postimageSha256: verified.postimageSha256,
  },
});

const gitIdentityRepair = async (args: ScenarioArgs): Promise<void> => {
  const root = requireArg(args, 0);
  const before = await repositoryLocalIdentity(root);
  const after = await repairRepositoryLocalIdentity(root, before, "Order Test", "new@example.invalid");
  let stale = false;
  try {
    await repairRepositoryLocalIdentity(root, before, "Wrong", "wrong@example.invalid");
  } catch {
    stale = true;
  }
  console.log(JSON.stringify({ before, after, stale, final: await repositoryLocalIdentity(root) }));
};

const gitIdentityDuplicate = async (args: ScenarioArgs): Promise<void> => {
  const root = requireArg(args, 0);
  const before = await repositoryLocalIdentity(root);
  let rejected = false;
  try {
    await repairRepositoryLocalIdentity(root, before, "Replacement", "new@example.invalid");
  } catch {
    rejected = true;
  }
  console.log(JSON.stringify({ before, rejected, after: await repositoryLocalIdentity(root) }));
};

const gitIdentityInclude = async (args: ScenarioArgs): Promise<void> => {
  const root = requireArg(args, 0);
  const before = await repositoryLocalIdentity(root);
  const written = await repairRepositoryLocalIdentity(root, before, "Direct Name", "direct@example.invalid");
  await restoreRepositoryLocalIdentity(root, before, written);
  console.log(JSON.stringify({ before, written, restored: await repositoryLocalIdentity(root) }));
};

const gitIdentityPartial = async (args: ScenarioArgs): Promise<void> => {
  const root = requireArg(args, 0);
  const wrapper = requireArg(args, 1);
  process.env.PATH = `${wrapper}:${process.env.PATH ?? ""}`;
  const before = await repositoryLocalIdentity(root);
  let failure = "";
  try {
    await repairRepositoryLocalIdentity(root, before, "Repaired Name", "repaired@example.invalid");
  } catch (error) {
    failure = String(error);
  }
  console.log(JSON.stringify({ before, failure, after: await repositoryLocalIdentity(root) }));
};

const sourceAuthority = async (args: ScenarioArgs): Promise<void> => {
  const stateRoot = requireArg(args, 0);
  const adopter = requireArg(args, 1);
  const manifest = parseProjectManifestText(readFileSync("pontivus-order.toml", "utf8"));
  const decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
  const selected: {
    ref: string;
    source: string;
    owner: string;
    sha256: string;
    full: string;
    artifact: ArtifactRef;
  }[] = [];
  for (const [ref, selection] of Object.entries(orderAuthoritySelectors)) {
    const source: string | undefined = manifest.refs[ref];
    if (source === undefined || source !== manifest.refs[selection.ownerVersion]) {
      throw Error("owner mismatch " + ref);
    }
    const bytes = new Uint8Array(readFileSync(source));
    const projected = selectOrderAuthorityRanges(ref, bytes);
    const full = projected.ranges.map(([a, b]) => decoder.decode(bytes.subarray(a, b))).join("");
    if (!full.trim()) throw Error("empty " + ref);
    const authoritySha256 = sha256(bytes);
    const entry: OrderAuthorityCatalog["entries"][number] = {
      repositoryPath: source,
      authorityLayer: selection.authorityLayer,
      sha256: authoritySha256,
      orderSource: { ref, ownerVersion: selection.ownerVersion, ranges: projected.ranges },
      conditional: projected.conditional,
    };
    const artifact: ArtifactRef = {
      id: `artifact_${crypto.randomUUID()}`,
      workItemId: "work_11111111-1111-4111-8111-111111111111",
      repositoryPath: source,
      role: "GOVERNANCE",
      authorityLayer: selection.authorityLayer,
      sha256: authoritySha256,
      gitCommit: "a".repeat(40),
      orderSource: applicableOrderSource(entry, []),
    };
    retainOrderAuthority(stateRoot, [adopter], artifact, bytes);
    if (!byteEqual(await readArtifactBytes(stateRoot, adopter, artifact), bytes)) {
      throw Error("wrong custody bytes " + ref);
    }
    selected.push({ ref, source, owner: selection.ownerVersion, sha256: authoritySha256, full, artifact });
  }
  const legacy = selected.find((value) => value.ref === "GW-DOC-CANONICAL-CONTRACTS-V2");
  if (
    !legacy ||
    legacy.full.includes("Every \x60acceptanceRefs\x60 and \x60authorityRefs\x60 value must resolve through the same manifest's")
  ) {
    throw Error("superseded same-manifest lookup leaked");
  }
  const current = selected.find((value) => value.ref === "GW-DOC-CANONICAL-CONTRACTS-V3");
  if (
    !current ||
    !current.full.includes("Absence of \x60orderSource\x60 preserves") ||
    current.full.includes("Order-source material custody") ||
    current.full.includes("SQLite v4 acceptance-event foundation") ||
    current.full.includes("Acceptance transport and presentation realization") ||
    current.full.includes("Productive admission implementation realization")
  ) {
    throw Error("current P6 semantic projection missing or contaminated");
  }
  const sourceBinding = selected.find((value) => value.ref === "GW-SPEC-ORDER-SOURCE-BINDING");
  const admission = selected.find((value) => value.ref === "GW-SPEC-ORDER-PRODUCTIVE-ADMISSION");
  const signed = selected.find((value) => value.ref === "GW-SPEC-ORDER-SIGNED-EXECUTION");
  const acceptance = selected.find((value) => value.ref === "GW-SPEC-ORDER-CANDIDATE-ACCEPTANCE");
  if (
    !sourceBinding?.full.includes("explicit stage/task refs resolve") ||
    sourceBinding.full.includes("Approval freshness is computed") ||
    !admission?.full.includes("Durable-decision human input") ||
    admission.full.includes("Candidate instruction immutability") ||
    !signed?.full.includes("Approval freshness is computed") ||
    signed.full.includes("Provider-specific permission realization") ||
    !acceptance?.full.includes("Acceptance observation and admission law") ||
    acceptance.full.includes("Acceptance event storage realization")
  ) {
    throw Error("stage-distinct current contract projection violated");
  }
  for (const ref of [...mandatoryOrderInstallationRefs(), ...pinnedOrderAuthoringRefs()]) {
    if (!selected.some((value) => value.ref === ref)) throw Error("missing mandatory installed ref " + ref);
  }
  const r1 = mandatoryOrderRuntimeRefs("R1");
  const r3 = mandatoryOrderRuntimeRefs("R3");
  if (
    r1.includes("GW-SPEC-ORDER-SIGNED-EXECUTION") ||
    r1.includes("GW-SPEC-ORDER-CANDIDATE-ACCEPTANCE") ||
    !r1.includes("GW-SPEC-ORDER-PRODUCTIVE-ADMISSION") ||
    !r3.includes("GW-SPEC-ORDER-SIGNED-EXECUTION") ||
    !r3.includes("GW-SPEC-ORDER-CANDIDATE-ACCEPTANCE")
  ) {
    throw Error("wrong stage applicability");
  }
  const conditions: readonly (readonly [readonly (typeof defaultRuleIds)[number][], string])[] = [
    [["GW-P1-DOD", "GW-P1-FCIS"], "domain behavior is functions over canonical typed data"],
    [["GW-P1-DOD", "GW-P1-STRICT-TYPING"], "tagged unions/enums plus explicit dispatch"],
    [["GW-P1-DOD", "GW-P1-FCIS", "GW-P1-SOC"], "Order-style application code does not define"],
    [["GW-P1-DOD", "GW-P1-DRY", "GW-P1-CANONICAL-OWNERSHIP"], "DTO families and parallel"],
    [["GW-P1-DRY", "GW-P1-CANONICAL-OWNERSHIP"], "transport and persistence encode"],
    [["GW-P1-FCIS", "GW-P1-SOC"], "vendor/framework objects stay"],
    [["GW-P1-SOC"], "Module size, LOC and function count may be used"],
  ];
  for (const overridden of [
    [],
    ...defaultRuleIds.map((ref) => [ref]),
    ["GW-P1-FCIS", "GW-P1-STRICT-TYPING"],
    ["GW-P1-DOD", "GW-P1-DRY"],
  ]) {
    const inherited = defaultRuleIds.filter((ref) => !overridden.includes(ref));
    const full = inherited
      .map((ref) => {
        const selection = orderAuthoritySelectors[ref];
        const bytes = new Uint8Array(readFileSync(manifest.refs[ref]));
        const projected = selectOrderAuthorityRanges(ref, bytes);
        const entry: OrderAuthorityCatalog["entries"][number] = {
          repositoryPath: manifest.refs[ref],
          authorityLayer: selection.authorityLayer,
          sha256: sha256(bytes),
          orderSource: { ref, ownerVersion: selection.ownerVersion, ranges: projected.ranges },
          conditional: projected.conditional,
        };
        return applicableOrderSource(entry, inherited)
          .ranges.map(([a, b]) => decoder.decode(bytes.subarray(a, b)))
          .join("");
      })
      .join("");
    for (const [requires, marker] of conditions) {
      if (full.includes(marker) !== requires.every((ref) => inherited.includes(ref))) {
        throw Error("wrong default condition " + marker);
      }
    }
    if (full.includes("Order itself adopts this default without exception")) throw Error("self-adoption leaked");
    for (const ref of inherited) if (!full.includes("**" + ref + " —")) throw Error("independent inherited rule lost " + ref);
  }
  const item = selected[0];
  if (item === undefined) throw Error("no Order authority selected");
  const blob = join(stateRoot, "authority", "sha256", item.sha256.slice(7));
  writeFileSync(blob, "tampered");
  let tamperRejected = false;
  try {
    await readArtifactBytes(stateRoot, adopter, item.artifact);
  } catch {
    tamperRejected = true;
  }
  rmSync(blob);
  let missingRejected = false;
  try {
    await readArtifactBytes(stateRoot, adopter, item.artifact);
  } catch {
    missingRejected = true;
  }
  console.log(
    JSON.stringify({
      refs: selected.map((value) => value.ref),
      tamperRejected,
      missingRejected,
      adopterEmpty: readdirSync(adopter).length === 0,
    }),
  );
};

const setupGuided = async (args: ScenarioArgs): Promise<void> => {
  const home = requireArg(args, 0);
  const stateRoot = requireArg(args, 1);
  const stdout: string[] = [];
  let prompts = 0;
  const code = await runInstallerGuidedSetup(
    { ...process.env, HOME: home, PONTIVUS_ORDER_STATE_ROOT: stateRoot },
    (value) => stdout.push(value),
    async () => {
      prompts += 1;
      return "";
    },
    true,
    { snapshot: captureInstallerConfigSnapshot(stateRoot), onPublished: () => {} },
    () => {},
  );
  console.log(
    JSON.stringify({ code, prompts, state: readOrderConfigState(stateRoot), stdout: stdout.join("") }),
  );
};

const projectBootstrap = async (args: ScenarioArgs): Promise<void> => {
  const root = requireArg(args, 0);
  const first = await prepareProjectRootForInstall(root, () => {});
  if (first === null) throw new TypeError("project root was not admitted");
  const manifest = await loadValidatedProjectManifest(root);
  const second = await prepareProjectRootForInstall(root, () => {});
  console.log(JSON.stringify({ first, manifest, second }));
};

const projectManifest = async (args: ScenarioArgs): Promise<void> => {
  const root = requireArg(args, 0);
  const manifest = await loadValidatedProjectManifest(root);
  const authority = await resolveAuthoritySources(root, manifest);
  console.log(
    JSON.stringify({
      ref: resolveAuthorityRef(manifest, "FR-1"),
      p1: authority.p1,
      concerns: resolveSurfaceConcernIds(manifest, ["src/x.ts"]),
      gates: resolveConcernGateIds(manifest, ["core"]),
      governanceGates: resolveGovernanceGateIds(manifest),
      matches: repositoryPatternMatches("src/**", "src/x.ts"),
    }),
  );
};

const projectInvalid = async (args: ScenarioArgs): Promise<void> => {
  await loadValidatedProjectManifest(requireArg(args, 0));
};

const repositoryCandidate = async (args: ScenarioArgs): Promise<void> => {
  const root = requireArg(args, 0);
  const workspace = requireArg(args, 1);
  const baseline = requireArg(args, 2);
  const replay = requireArg(args, 3);
  await proveRepositoryRoot(root);
  const bytes = await readCommittedFile(root, baseline, "file.txt");
  await createFreshCheckout(root, workspace, baseline);
  await Bun.write(workspace + "/file.txt", "changed\n");
  await Bun.write(workspace + "/new.txt", "new\n");
  const agents = await enumerateAgentInstructions(workspace);
  const capture = await captureCandidate(workspace);
  await replayAndVerifyCandidate(root, replay, baseline, capture);
  console.log(
    JSON.stringify({
      text: new TextDecoder().decode(bytes),
      agents,
      changedPaths: capture.changedPaths,
      patchSha256: capture.patchSha256,
    }),
  );
};

const capturePatch = async (args: ScenarioArgs): Promise<void> => {
  const capture = await captureCandidate(requireArg(args, 0));
  console.log(
    JSON.stringify({ changedPaths: capture.changedPaths, patch: new TextDecoder().decode(capture.patch) }),
  );
};

const stageWorkspace = async (args: ScenarioArgs): Promise<void> => {
  const root = requireArg(args, 0);
  const workspace = requireArg(args, 1);
  const baseline = requireArg(args, 2);
  const patchSha256 = await materializeStageInspectionWorkspace(root, workspace, baseline);
  proveWorkspaceEscapeConstraints(workspace);
  const capture = await captureCandidate(workspace);
  console.log(
    JSON.stringify({
      patchSha256,
      changedPaths: capture.changedPaths,
      tracked: readFileSync(workspace + "/file.txt", "utf8"),
      visible: readFileSync(workspace + "/visible-untracked.txt", "utf8"),
      ignoredExists: existsSync(workspace + "/ignored/ambient.txt"),
    }),
  );
};

const stageIgnoredAgents = async (args: ScenarioArgs): Promise<void> => {
  const root = requireArg(args, 0);
  const workspace = requireArg(args, 1);
  const baseline = requireArg(args, 2);
  await materializeStageInspectionWorkspace(root, workspace, baseline);
  console.log(
    JSON.stringify({
      agents: await enumerateAgentInstructions(workspace),
      tracked: readFileSync(workspace + "/node_modules/tracked.txt", "utf8"),
      dependencyAgentsExists: existsSync(
        workspace + "/node_modules/.pnpm/recharts@3.3.0/node_modules/recharts/AGENTS.md",
      ),
      ambientAgentsExists: existsSync(workspace + "/ambient/vendor/A/AGENTS.md"),
    }),
  );
};

const stageBaselineMismatch = async (args: ScenarioArgs): Promise<void> => {
  await materializeStageInspectionWorkspace(requireArg(args, 0), requireArg(args, 1), requireArg(args, 2));
};

const escapeOk = async (args: ScenarioArgs): Promise<void> => {
  proveWorkspaceEscapeConstraints(requireArg(args, 0));
  console.log(JSON.stringify({ ok: true }));
};

const escapeSymlink = async (args: ScenarioArgs): Promise<void> => {
  proveWorkspaceEscapeConstraints(requireArg(args, 0));
};

const escapeAgentsLink = async (args: ScenarioArgs): Promise<void> => {
  proveWorkspaceEscapeConstraints(requireArg(args, 0));
};

const escapeEditPath = async (args: ScenarioArgs): Promise<void> => {
  proveWorkspaceEscapeConstraints(requireArg(args, 0), ["editable/redirect/target.txt"]);
};

const documentationGitCommit = async (args: ScenarioArgs): Promise<void> => {
  const root = requireArg(args, 0);
  const paths = ["docs/tracked.md", "docs/new.md"];
  const status = await inspectDocumentationGit(root, paths);
  const expected = status.paths
    .filter((path) => path.state === "MODIFIED" || path.state === "UNTRACKED")
    .map((path) => ({ repositoryPath: path.repositoryPath, sha256: path.workingTreeSha256 }));
  const commit = await commitDocumentationPaths(
    root,
    status.headCommit,
    expected,
    "docs(order): save work_11111111-1111-4111-8111-111111111111 documentation",
  );
  const after = await inspectDocumentationGit(root, paths);
  console.log(JSON.stringify({ status, commit, after }));
};

const documentationGitDeletion = async (args: ScenarioArgs): Promise<void> => {
  const root = requireArg(args, 0);
  const status = await inspectDocumentationGit(root, ["docs/tracked.md"]);
  const commit = await commitDocumentationPaths(
    root,
    status.headCommit,
    [{ repositoryPath: "docs/tracked.md", sha256: null }],
    "docs(order): save work_11111111-1111-4111-8111-111111111111 documentation",
  );
  const after = await inspectDocumentationGit(root, ["docs/tracked.md"]);
  console.log(JSON.stringify({ status, commit, after }));
};

const documentationGitAttempt = async (args: ScenarioArgs): Promise<void> => {
  const root = requireArg(args, 0);
  const status = await inspectDocumentationGit(root, ["docs/tracked.md"]);
  const path = status.paths[0];
  if (path === undefined) throw new TypeError("governed documentation path is missing");
  let error: string | null = null;
  try {
    await commitDocumentationPaths(
      root,
      status.headCommit,
      [{ repositoryPath: path.repositoryPath, sha256: path.workingTreeSha256 }],
      "docs(order): adversarial persistence proof",
    );
  } catch (cause) {
    error = cause instanceof Error ? cause.message : String(cause);
  }
  console.log(JSON.stringify({ status, error }));
};

const proposalOffset = async (args: ScenarioArgs): Promise<void> => {
  const root = requireArg(args, 0);
  const original = requireArg(args, 1);
  const patch = requireArg(args, 2);
  let rejected = false;
  try {
    const base = sha256Text(original);
    const verified = await verifyProposalPatchAdoption(root, "proposal.md", base, patch);
    await adoptProposalPatch(root, "proposal.md", base, patch, proposalAdoptionIntent(verified), verified);
  } catch {
    rejected = true;
  }
  console.log(
    JSON.stringify({ rejected, preserved: readFileSync(join(root, "proposal.md"), "utf8") === original }),
  );
};

const proposalParity = async (args: ScenarioArgs): Promise<void> => {
  const root = requireArg(args, 0);
  const path = requireArg(args, 1);
  const before = requireArg(args, 2) === "1" ? requireArg(args, 3) : null;
  const after = requireArg(args, 4);
  const patch = requireArg(args, 5);
  const base = before === null ? null : sha256Text(before);
  const bytes = readProposalBase(root, path, base);
  const exact = interpretMarkdownProposal(path, base, bytes, patch);
  if (exact.kind !== "success") throw new Error(exact.reason);
  const encoder = new TextEncoder();
  const reconstruct = (excluded: "removed" | "added"): Uint8Array =>
    encoder.encode(exact.runs.filter((run) => run.kind !== excluded).map((run) => run.text).join(""));
  const expected = encoder.encode(after);
  if (
    !byteEqual(exact.postimage, expected) ||
    !byteEqual(reconstruct("removed"), expected) ||
    !byteEqual(reconstruct("added"), bytes ?? encoder.encode(""))
  ) {
    throw new Error("roundtrip mismatch");
  }
  await verifyProposalPatchAdoption(root, path, base, patch);
  if (
    before === null
      ? existsSync(join(root, path))
      : readFileSync(join(root, path), "utf8") !== before
  ) {
    throw new Error("verification mutated live base");
  }
  const verified = await verifyProposalPatchAdoption(root, path, base, patch);
  const intent = proposalAdoptionIntent(verified);
  const adopted = await adoptProposalPatch(root, path, base, patch, intent, verified);
  const replayed = await adoptProposalPatch(root, path, base, patch, intent, verified);
  console.log(
    JSON.stringify({
      adopted,
      replayed,
      bytes: readFileSync(join(root, path), "utf8"),
      mode: statSync(join(root, path)).mode & 0o111,
    }),
  );
};

const adoptProposal = async (args: ScenarioArgs): Promise<void> => {
  const root = requireArg(args, 0);
  const diff = requireArg(args, 1);
  const verified = await verifyProposalPatchAdoption(root, "proposal.md", null, diff);
  const result = await adoptProposalPatch(root, "proposal.md", null, diff, proposalAdoptionIntent(verified), verified);
  console.log(JSON.stringify({ result }));
};

const adoptProposalReconcile = async (args: ScenarioArgs): Promise<void> => {
  const root = requireArg(args, 0);
  const bytes = new Uint8Array(readFileSync(join(root, "proposal.md")));
  const intent: Parameters<typeof adoptProposalPatch>[4] = {
    id: newRunEventId(),
    event: {
      tag: "ARTIFACT_PROPOSAL_ADOPTION_REQUESTED",
      proposalEventId: newRunEventId(),
      baseGitMode: null,
      postimageSha256: sha256(bytes),
    },
  };
  const result = await adoptProposalPatch(root, "proposal.md", null, requireArg(args, 1), intent);
  console.log(JSON.stringify({ result }));
};

const adoptProposalSymlink = async (args: ScenarioArgs): Promise<void> => {
  const root = requireArg(args, 0);
  const verified = await verifyProposalPatchAdoption(root, "link.md", null, "");
  await adoptProposalPatch(root, "link.md", null, "", proposalAdoptionIntent(verified), verified);
};

const fileWriteReplace = async (args: ScenarioArgs): Promise<void> => {
  const target = requireArg(args, 0);
  const root = requireArg(args, 1);
  const oldHash = sha256(new TextEncoder().encode("before\n"));
  const first = replaceRegularFileExpectedHash(target, oldHash, new TextEncoder().encode("after\n"));
  const second = replaceRegularFileExpectedHash(target, oldHash, new TextEncoder().encode("should-not-win\n"));
  console.log(
    JSON.stringify({
      first,
      second,
      text: readFileSync(target, "utf8"),
      temporary: readdirSync(root).filter((name) => name.startsWith(".order-write-")),
    }),
  );
};

const fileCreateExclusive = async (args: ScenarioArgs): Promise<void> => {
  const target = requireArg(args, 0);
  let rejected = false;
  try {
    createRegularFileExclusive(target, new TextEncoder().encode("replacement\n"));
  } catch {
    rejected = true;
  }
  console.log(JSON.stringify({ rejected, text: readFileSync(target, "utf8") }));
};

const markdownInvalid = async (args: ScenarioArgs): Promise<void> => {
  const root = requireArg(args, 0);
  const target = requireArg(args, 1);
  const before = new Uint8Array(readFileSync(target));
  let rejected = false;
  try {
    replaceWorkingTreeMarkdown(root, "invalid.md", sha256(before), "replacement\n");
  } catch {
    rejected = true;
  }
  console.log(
    JSON.stringify({
      rejected,
      unchanged: Buffer.from(readFileSync(target)).equals(Buffer.from(before)),
    }),
  );
};

const sourceCreateScan = async (args: ScenarioArgs): Promise<void> => {
  const root = requireArg(args, 0);
  const id = "work_11111111-1111-4111-8111-111111111111";
  const metadata: WorkItemSourceMetadata = {
    formatVersion: 1,
    id,
    projectId: "fixture",
    concernIds: ["core"],
    schemaId: "change-v1",
  };
  const markdown = renderWorkItemSourceMarkdown(metadata, "Portable source");
  const created = createWorkItemSourceFile(root, "docs/order/work-items", id, markdown);
  const scanned = scanWorkItemSources(root, "fixture", "docs/order/work-items");
  console.log(
    JSON.stringify({
      created,
      paths: scanned.sources.map((source) => source.path),
      diagnostics: scanned.diagnostics,
    }),
  );
};

const archiveMarker = async (args: ScenarioArgs): Promise<void> => {
  const root = requireArg(args, 0);
  const id = requireArg(args, 1);
  const before = readWorkItemArchived(root, "docs/order/work-items", id);
  setWorkItemArchivedFile(root, "docs/order/work-items", id, true);
  const afterArchive = readWorkItemArchived(root, "docs/order/work-items", id);
  setWorkItemArchivedFile(root, "docs/order/work-items", id, false);
  const afterRestore = readWorkItemArchived(root, "docs/order/work-items", id);
  console.log(JSON.stringify({ before, afterArchive, afterRestore }));
};

const archiveMarkerInvalid = async (args: ScenarioArgs): Promise<void> => {
  readWorkItemArchived(requireArg(args, 0), "docs/order/work-items", requireArg(args, 1));
};

const sourceUnsupportedSchema = async (args: ScenarioArgs): Promise<void> => {
  const root = requireArg(args, 0);
  const scanned = scanWorkItemSources(root, "fixture", "docs/order/work-items");
  console.log(JSON.stringify({ sources: scanned.sources.length, diagnostics: scanned.diagnostics }));
};

const sourceBoundary = async (args: ScenarioArgs): Promise<void> => {
  const root = requireArg(args, 0);
  const attempts: Record<string, boolean> = {};
  for (const [key, path] of [
    ["escape", "../outside.md"],
    ["symlink", "link.md"],
    ["directory", "directory.md"],
  ] as const) {
    try {
      readWorkItemSource(root, path);
      attempts[key] = false;
    } catch {
      attempts[key] = true;
    }
  }
  console.log(JSON.stringify(attempts));
};

const main = async (): Promise<void> => {
  const name = process.argv[2];
  const args = process.argv.slice(3);
  switch (name) {
    case "git-identity-repair":
      return gitIdentityRepair(args);
    case "git-identity-duplicate":
      return gitIdentityDuplicate(args);
    case "git-identity-include":
      return gitIdentityInclude(args);
    case "git-identity-partial":
      return gitIdentityPartial(args);
    case "source-authority":
      return sourceAuthority(args);
    case "setup-guided":
      return setupGuided(args);
    case "project-bootstrap":
      return projectBootstrap(args);
    case "project-manifest":
      return projectManifest(args);
    case "project-invalid":
      return projectInvalid(args);
    case "repository-candidate":
      return repositoryCandidate(args);
    case "capture-patch":
      return capturePatch(args);
    case "stage-workspace":
      return stageWorkspace(args);
    case "stage-ignored-agents":
      return stageIgnoredAgents(args);
    case "stage-baseline-mismatch":
      return stageBaselineMismatch(args);
    case "escape-ok":
      return escapeOk(args);
    case "escape-symlink":
      return escapeSymlink(args);
    case "escape-agents-link":
      return escapeAgentsLink(args);
    case "escape-edit-path":
      return escapeEditPath(args);
    case "documentation-git-commit":
      return documentationGitCommit(args);
    case "documentation-git-deletion":
      return documentationGitDeletion(args);
    case "documentation-git-attempt":
      return documentationGitAttempt(args);
    case "proposal-offset":
      return proposalOffset(args);
    case "proposal-parity":
      return proposalParity(args);
    case "adopt-proposal":
      return adoptProposal(args);
    case "adopt-proposal-reconcile":
      return adoptProposalReconcile(args);
    case "adopt-proposal-symlink":
      return adoptProposalSymlink(args);
    case "file-write-replace":
      return fileWriteReplace(args);
    case "file-create-exclusive":
      return fileCreateExclusive(args);
    case "markdown-invalid":
      return markdownInvalid(args);
    case "source-create-scan":
      return sourceCreateScan(args);
    case "archive-marker":
      return archiveMarker(args);
    case "archive-marker-invalid":
      return archiveMarkerInvalid(args);
    case "source-unsupported-schema":
      return sourceUnsupportedSchema(args);
    case "source-boundary":
      return sourceBoundary(args);
    default:
      throw new TypeError(`unknown shell scenario: ${String(name)}`);
  }
};

void main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
