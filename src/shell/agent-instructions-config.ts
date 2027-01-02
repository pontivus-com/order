import { closeSync, constants, fstatSync, lstatSync, openSync, readFileSync } from "node:fs";
import { join } from "node:path";

import {
  assignmentKey,
  parseProjectAgentInstructionsConfig,
  serializeAgentInstructionsConfig,
  validateSkillSourceRecords,
} from "../core/agent-instructions.ts";
import {
  type AgentInstructionsConfigV3,
  AgentInstructionsConfigV3Schema,
  type CuratedSkillSourceRecord,
  type Sha256,
  Sha256Schema,
  type SkillLibrarySourceCatalog,
  SkillLibrarySourceCatalogSchema,
} from "../core/contracts.ts";
import { canonicalJson } from "../core/canonical.ts";
import { captureInstallerFileSnapshot, type InstallerConfigPublication, publishInstallerBytes } from "./config.ts";
import { createRegularFileExclusive, replaceRegularFileExpectedHash } from "./file-write.ts";
import { ensureSupportedStateRoot, sha256, sha256Text } from "./runtime.ts";

const agentInstructionsPath = (stateRoot: string): string => join(stateRoot, "agent-instructions.json");

const shippedAgentInstructionsBytes = (): Uint8Array =>
  new Uint8Array(readFileSync(new URL("../../resources/agent-instructions.json", import.meta.url)));

/**
 * D05.7/SD02: one immutable packaged source-record catalog, read-only from the
 * same packaged file by the browser and the server. Its strict shape is owned by
 * core/contracts.ts (SkillLibrarySourceCatalogSchema); this shell boundary proves
 * the packaged bytes are the reviewed records by checking each effective Markdown
 * hash against its source record. No mutable fetch or parallel schema owner.
 */
export type AgentSkillSourceRecord = CuratedSkillSourceRecord;
export type AgentSkillLibraryCatalog = SkillLibrarySourceCatalog;

const decodeAgentLibraryBytes = (bytes: Uint8Array): string => new TextDecoder("utf-8", { fatal: true }).decode(bytes);

/** Parse the immutable catalog with the canonical schema and verify reviewed hashes. */
export const readAgentSkillLibrary = (): AgentSkillLibraryCatalog => {
  const bytes = new Uint8Array(readFileSync(new URL("../../resources/agent-skill-library.json", import.meta.url)));
  const parsed = SkillLibrarySourceCatalogSchema.parse(JSON.parse(decodeAgentLibraryBytes(bytes)) as unknown);
  for (const record of parsed.records) {
    if (sha256Text(record.markdown) !== record.sha256) {
      throw new TypeError(`agent skill library effective content changed: ${record.sourceId}`);
    }
  }
  return parsed;
};

/** Identity of the packaged catalog bytes, for bundled/server equality proof. */
export const agentSkillLibrarySha256 = (): Sha256 =>
  Sha256Schema.parse(
    sha256(new Uint8Array(readFileSync(new URL("../../resources/agent-skill-library.json", import.meta.url)))),
  );

const validateAgentInstructionsDescriptor = (descriptor: number): void => {
  const stat = fstatSync(descriptor);
  if (!stat.isFile()) {
    throw new TypeError("agent-instructions.json must be a regular file");
  }
  if ((stat.mode & 0o077) !== 0) {
    throw new TypeError("agent-instructions.json must not grant group or other access");
  }
  if (typeof process.getuid === "function" && stat.uid !== process.getuid()) {
    throw new TypeError("agent-instructions.json must be owned by the current user");
  }
};

/** Read a saved complete document strictly; absence is never merged with the shipped default. */
const readSavedAgentInstructionsBytes = (stateRoot: string): Uint8Array | null => {
  const target = agentInstructionsPath(stateRoot);
  const entry = lstatSync(target, { bigint: true, throwIfNoEntry: false });
  if (entry === undefined) return null;
  if (!entry.isFile()) {
    throw new TypeError(`agent-instructions.json must be a regular non-symlink file: ${target}`);
  }
  const descriptor = openSync(target, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    validateAgentInstructionsDescriptor(descriptor);
    const opened = fstatSync(descriptor, { bigint: true });
    if (entry.dev !== opened.dev || entry.ino !== opened.ino || entry.mode !== opened.mode) {
      throw new TypeError(`agent-instructions.json changed during inspection: ${target}`);
    }
    return new Uint8Array(readFileSync(descriptor));
  } finally {
    closeSync(descriptor);
  }
};

/** Current productive saved-instruction state (P6 §35.12 v3). */
export type ProjectAgentInstructionsState = Readonly<{
  configuration: AgentInstructionsConfigV3;
  sha256: Sha256;
}>;

const stateFromBytes = (
  configuration: AgentInstructionsConfigV3,
  bytes: Uint8Array,
): ProjectAgentInstructionsState => ({
  configuration,
  sha256: Sha256Schema.parse(sha256(bytes)),
});

/**
 * P6 §34.5/§35.12: a malformed or inconsistent saved v3 document is a genuine
 * daemon defect, not a recoverable readiness prerequisite and never absence.
 * The external message is safe; the detailed schema diagnostic stays on the
 * failure object for internal logging and is never returned to the client.
 */
export type AgentInstructionsReadDefect = TypeError & Readonly<{ defect: true; diagnostic: string }>;

const readDefect = (error: unknown): AgentInstructionsReadDefect => {
  const diagnostic = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
  return Object.assign(new TypeError("saved agent instructions cannot be read safely"), {
    defect: true as const,
    diagnostic,
  });
};

/**
 * Current strict v3 structural view. The core v3 schema owns each exact shape;
 * these guards only read the stable identity fields on every current load/save.
 */
type IntegrityConfig = Pick<AgentInstructionsConfigV3, "version" | "skills" | "prompts" | "assignments">;

/**
 * D05.3a: preserve the strict v3 shipped skill identities. New local definitions
 * use the application-owned local/ namespace and explicit LOCAL origin; new
 * curated definitions must match the immutable reviewed source. Every skill
 * origin is checked against the packaged catalog on the current read path.
 */
export const assertInstructionCatalogIntegrity = (
  candidate: IntegrityConfig,
  shipped: IntegrityConfig = parseProjectAgentInstructionsConfig(shippedAgentInstructionsBytes()),
): void => {
  const shippedIds = new Set(shipped.skills.map((skill) => skill.id));
  const catalog = readAgentSkillLibrary();
  const curated = new Set(catalog.records.map((record) => record.sourceId));
  const present = new Set(candidate.skills.map((skill) => skill.id));
  for (const id of shippedIds) {
    if (!present.has(id)) throw new TypeError(`agent-instructions preserves the existing skill: ${id}`);
  }
  for (const skill of candidate.skills) {
    if (shippedIds.has(skill.id)) continue;
    if (
      /^local\/[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(skill.id) &&
      skill.origin.kind === "LOCAL"
    )
      continue;
    if (!curated.has(skill.id)) {
      throw new TypeError(`agent-instructions references an unqualified skill: ${skill.id}`);
    }
    if (skill.origin.kind !== "CURATED" || skill.origin.sourceId !== skill.id) {
      throw new TypeError(`new curated skill requires an exact reviewed origin: ${skill.id}`);
    }
  }
  validateSkillSourceRecords(candidate as AgentInstructionsConfigV3, catalog, sha256Text);
};

/** Prompt IDs and assignment keys are fixed shipped identities; skill IDs follow the reviewed catalog. */
const assertFixedInstructionInventory = (candidate: IntegrityConfig, shipped: IntegrityConfig): void => {
  const ids = (values: readonly { id: string }[]): string =>
    [...values]
      .map((value) => value.id)
      .sort()
      .join("\n");
  const keys = (values: readonly Parameters<typeof assignmentKey>[0][]): string =>
    [...values].map(assignmentKey).sort().join("\n");
  if (ids(candidate.prompts) !== ids(shipped.prompts) || keys(candidate.assignments) !== keys(shipped.assignments)) {
    throw new TypeError("agent-instructions prompt identities and assignment keys are fixed");
  }
  assertInstructionCatalogIntegrity(candidate, shipped);
};

/** The strict v3 shipped catalog identity; no historical decode occurs here. */
export const shippedV3Configuration = (): AgentInstructionsConfigV3 =>
  parseProjectAgentInstructionsConfig(shippedAgentInstructionsBytes());

/** Current productive readback: strict v3 shipped catalog plus v3 current SHA validation. */
export const readAgentInstructionsState = (stateRoot: string): ProjectAgentInstructionsState => {
  const shipped = shippedV3Configuration();
  const saved = readSavedAgentInstructionsBytes(stateRoot);
  if (saved !== null) {
    let configuration: AgentInstructionsConfigV3;
    try {
      configuration = parseProjectAgentInstructionsConfig(saved);
      assertFixedInstructionInventory(configuration, shipped);
    } catch (error) {
      // Never let malformed persisted bytes masquerade as absent configuration
      // or as a Project-model prerequisite; retain the diagnostic internally.
      throw readDefect(error);
    }
    return stateFromBytes(configuration, saved);
  }
  // Absent file: shipped catalog in v3 shape with empty projectSettings. Its
  // identity is the canonical v3 bytes that a first explicit adoption writes.
  return stateFromBytes(shipped, new TextEncoder().encode(serializeAgentInstructionsConfig(shipped)));
};

// Exact v3 definitions from a76a900e, 165e6510, 4b8107d0, e1fee074, acb5e587 and 291e6bfa. Hash the whole
// definition including id, name and origin so a local edit never matches by id.
const previousShippedSkills = new Set<string>([
  "sha256:ee663bee298944e8b25fa0c5e716728515999ee88324c1a587c8b60bbf8c7795", // research
  "sha256:2c2e800eb015e5abc4c2fff6f4c6c83f5d0973e508c9a5424d24cde3b89aa22f", // requirements
  "sha256:7811bccef1614142344196cb6b42cd3af9af0ef565803f9b6dee2b9a14bf64ea", // architecture
  "sha256:4ea073a262424c0dc7bdd7369ffccbfbb2ad6c07e6e3c59793cc7d6afb7cd1d5", // planning
  "sha256:0ce578a4a6ddc1ede74621c0b82404a1f8176aa1bc9d82319739f6543c442df2", // engineering
  "sha256:4513a459795539329210c53375450a7a66607af2a51291fb3377d18f868d077a", // backend
  "sha256:2bffd66ef66a4cf7d351883add42b44fd9af60656854bdb1e990329e26cbf495", // ux-design
  "sha256:3f6a7f08c184c200fd3ebe21f9561a3a3c97625a4ab00989ee24bf59d31bcbf2", // ui-engineering
  "sha256:daae91ccbbc15d845dd00caa5ee9584648be8b37a6c864c1198f24f76321f44b", // devops
  "sha256:dbb1bd7b9fac4694a85fad962bb79080f56328fc60a0f977e31a95054d9d2d86", // documentation
  "sha256:b9c05c0f4e9f9e0e10141523484abe353e17d00741568a2519e782d4ca63abf2", // qa
  "sha256:22ec7cbc2c25be25eed50d1f76bb2e4176c501fb7565cfb2abaed982ec515ea4", // qc
  "sha256:fbfc8cfb6f37fe7dbf43b1b998ae8c394988fa990ac36ce22e9e469d3e0a2561", // research
  "sha256:775c83a5e0cb4df2e3ef3ab365ce66804f20a4b0235c8589e03c6161334731fb", // requirements
  "sha256:a884ecb3de11c3d298faa127be5d84ded2a6695d61f4550e148a71ac1157e75c", // architecture
  "sha256:034247c2e5788ab104fb02950c97b8cef488448d90045c2b372dc764012b136e", // planning
  "sha256:2eadf5396f230c0331fc7005c43d8bcb4ebf1da2e9d6bd12452559803417c4bf", // engineering
  "sha256:35b0918206bf6eb5c2597821cb50e0cdd76fd4f2396f881122f083035bf5acaa", // backend
  "sha256:b6307aa6ff322af7e0c7dc4b7fed7a965268e0f6ab94e8b08909ff223536b378", // ux-design
  "sha256:edae11298383226dfab2d10eeb0faa7c2a5e8ee89157d6fe705a7b657b8a7bda", // ui-engineering
  "sha256:35595d626637d4dd38ff316fd209b2c8a645fd3ffd63fac3c665706a901b8c30", // devops
  "sha256:4730dcc850da8583c98b16e744d80f4f06c75af9c4458b47df53651d75a70655", // documentation
  "sha256:a27e46c4df2fd8e2476aed7aabc85ddc52180b06b8d7ee222f7ca300cbe981a6", // qa
  "sha256:3f94517271d2437aed217fc41ffee71a20dd6e1a6df72d3ee6fda9f9b16e02e7", // qc
  "sha256:e421c168076fd2dc4104b866b9738d2f55ae52825b06d0e7e091aed85a3741e7", // moka/adversarial-tester
  "sha256:bb94c2a3d4b0259de52951c733ad219ccfb2a87f87fffc3ae401d0e7180af11a", // moka/agent-safety-audit
  "sha256:cdf09773fb323cf35c7e42fafa6f80af46d0875664ae392d0c550a99e8a3c063", // moka/bug-triage
  "sha256:d7dd73f9ef4e42a4f386fcd90bd5179dec871d58d48dd697b3b5bbfa8d317462", // moka/grill-me
  "sha256:56fd97f520a1b4d9cd30e08115b754d9ecbb8a92fb7641866c3282c066ea0c6f", // moka/legacy-testing
  "sha256:5a651302c22fd7646dd6397c4216d0c62ef782cb6cc6491ad213082ef28d3737", // moka/model-check-design
  "sha256:cd21338fa7535d79094008493d17e175991b596f31076a40c9c0e78d902d40a7", // moka/mutation-testing
  "sha256:302288c50e8a0735c3f4ca0979e303a62d7c552f56bda3567b6b48a39a952080", // moka/pr-tour
  "sha256:7604e04db4436a0d6cd3f8e9ae34e26345fa5b2fd691da13cbe684106767f0c4", // moka/property-testing
  "sha256:ba6c80eb05f901f2ef158100599517633370faee1f20783c3aca1261e648e6a1", // moka/write-great-skill
  "sha256:4d02626fd5ca3ac4e5625617499c5926e8acecc1fdaafee08577d5abfbc5a915", // planning
  "sha256:07ed8011af117fb138f0286213e2790fe90e37c4ca09a7dffa096697fb825228", // engineering
  "sha256:15ff2c5b96144724a873808266bad97fe897f71060e8120e99d96ff89c8bd3d5", // ui-engineering
  "sha256:ec5991f2a33c8f25e0d7fa90b18f5340be5e1c840283d6453d62e1447bf7cc74", // qa
  "sha256:700c193d56b54a238b12a98ca51b435b9c8c8cc57fd073801e3de0171db9c0c7", // qc
  "sha256:62fe25a7102e1650c24359345d841b188ee26a4a7404a84c24f2ba3e7feca04f", // moka/adversarial-tester
  "sha256:476281377074864ab89fbfd0b1dcc03a03ce4ff61f77680c9122dbea7f1f426d", // moka/agent-safety-audit
  "sha256:33a716fc7aa85aae9eb823db62178a1afe2a98b2f3c1dd3f3592eeb7863bdb99", // moka/bug-triage
  "sha256:9b1f387924e93438c28ba4072f5cc09841b791f690165a0e84004414c6bbfe49", // moka/grill-me
  "sha256:298ced817434d10b9ea811fb05262a69b680fb907c7ecf361ff83787cc511903", // moka/legacy-testing
  "sha256:f180adac4cd6ecd58f3e2e4c2bf72d33ea567c4f8879d8356bcc6051367c5fe3", // moka/model-check-design
  "sha256:e1c0fb473f36f918944d1411cb826d77ef472c92ec447d64655273e93e39c6c6", // moka/mutation-testing
  "sha256:38ca30a0cbea333ae072374279722bd586ae88f54510415110b7c9ef3d39867a", // moka/pr-tour
  "sha256:083513f18666ed3e0b626cf96533bfa895033f33e18a4f885cbddbe68e6f89a7", // moka/property-testing
  "sha256:dbbaedd67992b506e64233d52e023c40a007f9060e2dbc81cb3a77861eeb8ec4", // moka/write-great-skill
  "sha256:abee16bf28f029c06c34613d0ab36ef3b836c70ebc942156aedbf507be88d002", // planning
  "sha256:9b84f95e39943defeeae728de836827435cb8458a6af0ebac472ef81d1a7e1e8", // engineering
  "sha256:e69c623b1850c694ca10c2b4e68f64e91a634d0d352edcbf2fd9464004c0c621", // qa
  "sha256:ee6dbfe01c8d52e774f29caf3a4fc81ce7b6d8689720d2352995cbcf29ad6376", // qc
  "sha256:bb90d10cb930419855eeb90acb47b5e7cd3922b1c37571cec3df88b1e3345f9d", // moka/adversarial-tester
  "sha256:29a9712c4fbaeae7f1708e95aabea647c4f17c4679eecfd815351535707e4a7f", // moka/bug-triage
  "sha256:249595bc673561d7bbe07b042e101ab347aabe0f98c491bc15d2f5bb8736e4ca", // moka/legacy-testing
  "sha256:53be668445a8e1ff666c6ef21bbb88205c91eb83287c30b77ec4e2275919fd68", // moka/model-check-design
  "sha256:4da89f6acd13e4734327863ab0a6e2c766dd76b58643d32e5ba1892e3cdfa185", // moka/mutation-testing
  "sha256:340b9f7994fe9a6251dd37b43b3e084f3e93e989158d56cb424104cffa1cb844", // moka/property-testing
  "sha256:8b5563664127ab6edba8a512830f6862f315d180181e29cbb902ff2ccf1c0913", // planning
  "sha256:ffad0d8125276dffcf5f4825ca297307e92d353b3f076e085fc49f977f493f84", // engineering
  "sha256:034546be98d8f9bee26a78a14a457e1ae6c1fbbdbd52e09835ca4a11670a4a11", // qa
  "sha256:a37fffd9a24b39373f5133c4bb3f83235c50bd041dad3b27f0bd9d0df042e9e6", // qc
  "sha256:5c9eb2fdfafd2bb692e8619c84bb0ce15d889471db8d12ff8cf4bead01a6aa73", // moka/adversarial-tester
  "sha256:c8e6c139d9c10004653a02c65ab33e4b5ef53bc079e7dd481abc19b89044229d", // moka/bug-triage
  "sha256:61faf8e74a7f691b29ef1f5000ff86b68b18b3026d5e492cfebabae82c2efb74", // moka/legacy-testing
  "sha256:707ffadeb38c20bf2330f9decc242e9886c7263e53d221c30ebe219a368f1005", // moka/model-check-design
  "sha256:06326a021dc7a1b34545779864308390796294c61b6ebde484533b7017e037cf", // moka/mutation-testing
  "sha256:f8138e673d27939efbfeb49a8d04188d2806100bc8ccfd0d08921dd028a48a55", // moka/property-testing
  "sha256:861db660b312877821187092bf38dfe4d3681fa8cfb2f08af43919f4d3b734d4", // planning
]);

const previousR3Prompt = "sha256:b4e3d797fab1f537f34818dab63739a46fd9a6028d5442789f2e232a532a59cc";

/** Prepare the exact current-format catalog refresh before guarded installer publication. */
export const prepareInstructionRefresh = (
  stateRoot: string,
): Readonly<{
  configuration: AgentInstructionsConfigV3;
  expectedSha256: Sha256;
}> | null => {
  const bytes = readSavedAgentInstructionsBytes(stateRoot);
  if (bytes === null) return null;
  const source = parseProjectAgentInstructionsConfig(bytes);
  const shipped = shippedV3Configuration();
  const currentR3 = shipped.prompts.find((prompt) => prompt.id === "r3");
  const savedR3 = source.prompts.find((prompt) => prompt.id === "r3");
  if (!currentR3 || !savedR3) throw new TypeError("missing shipped R3 prompt");
  const saved = canonicalJson(savedR3);
  if (saved !== canonicalJson(currentR3) && sha256Text(saved) !== previousR3Prompt)
    throw new TypeError("unrecognized shipped R3 prompt");
  const prompts = source.prompts.map((prompt) => (prompt === savedR3 ? currentR3 : prompt));
  const skills = source.skills.map((skill) => {
    if (!previousShippedSkills.has(sha256Text(canonicalJson(skill)))) return skill;
    const replacement = shipped.skills.find((item) => item.id === skill.id);
    if (!replacement) throw new TypeError(`missing replacement for shipped skill ${skill.id}`);
    return replacement;
  });
  const config = AgentInstructionsConfigV3Schema.parse({ ...source, skills, prompts });
  if (config.skills.find((skill) => skill.id === "planning")?.origin.kind !== "CURATED")
    throw new TypeError("missing curated planning skill");
  assertFixedInstructionInventory(config, shipped);
  if (canonicalJson(config) === canonicalJson(source)) return null;
  return { configuration: config, expectedSha256: Sha256Schema.parse(sha256(bytes)) };
};

export const captureInstallerInstructionsSnapshot = (
  stateRoot: string,
  onIncompleteCapture: (recoveryPath: string) => void,
) => captureInstallerFileSnapshot(stateRoot, agentInstructionsPath(stateRoot), onIncompleteCapture);

/** Expected-SHA v3 publication; the exact current document is the only input. */
export const writeAgentInstructionsExpected = (
  stateRoot: string,
  expectedSha256: Sha256,
  configuration: AgentInstructionsConfigV3,
  installer?: InstallerConfigPublication,
): ProjectAgentInstructionsState | null => {
  ensureSupportedStateRoot(stateRoot);
  const expected = Sha256Schema.parse(expectedSha256);
  const shipped = shippedV3Configuration();
  const canonical = AgentInstructionsConfigV3Schema.parse(configuration);
  assertFixedInstructionInventory(canonical, shipped);
  const bytes = new TextEncoder().encode(serializeAgentInstructionsConfig(canonical));
  parseProjectAgentInstructionsConfig(bytes);

  const target = agentInstructionsPath(stateRoot);
  if (installer !== undefined) {
    const original = installer.snapshot.original;
    if ((original?.sha256 ?? readAgentInstructionsState(stateRoot).sha256) !== expected) return null;
    const observed = publishInstallerBytes(target, bytes, installer);
    return stateFromBytes(parseProjectAgentInstructionsConfig(observed), observed);
  }
  if (readSavedAgentInstructionsBytes(stateRoot) === null) {
    if (readAgentInstructionsState(stateRoot).sha256 !== expected) return null;
    createRegularFileExclusive(target, bytes);
    return stateFromBytes(parseProjectAgentInstructionsConfig(bytes), bytes);
  }

  const result = replaceRegularFileExpectedHash(target, expected, bytes);
  if (result.tag === "STALE") return null;
  return stateFromBytes(parseProjectAgentInstructionsConfig(bytes), bytes);
};
