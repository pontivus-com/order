// The single stopped-only conversion/custody owner. Every historical decode,
// canonicalization, adoption projection and old-format write lives here. The
// module is loaded only by the installer; no ordinary CLI/setup entrypoint has
// a transitive import path to it. It reuses the shell installer's snapshot,
// SQLite, file and manifest owners rather than introducing a second writer.

import {
  closeSync,
  constants,
  existsSync,
  fstatSync,
  lstatSync,
  openSync,
  readFileSync,
  readdirSync,
  realpathSync,
  statSync,
} from "node:fs";
import { isAbsolute, join, normalize, relative, sep } from "node:path";

import { requireBindingMethods } from "../core/agent-instructions.ts";
import { linkedSubmission } from "../core/candidate-verification.ts";
import { canonicalJson, isProviderTurnTrigger, orderedEvents } from "../core/canonical.ts";
import { canonicalAbsolutePathIsWithinRoot } from "../core/governance.ts";
import { duplicateWorkItemSourceIds, workItemDocumentPath, workItemKindForSchema } from "../core/work-item-source.ts";
import {
  type AgentInstructionsConfigV3,
  type OpenCodeModelRef,
  OpenCodeModelRefSchema,
  type OrderConfigV5,
  OrderConfigV5Schema,
  type RepositoryPath,
  type RunId,
  type Run,
  type RunEvent,
  type EvidenceRef,
  HISTORICAL_PROVENANCE_PATH,
  type HistoricalRunProvenanceV1,
  HistoricalRunProvenanceV1Schema,
  InstructionBindingV3Schema,
  InstructionBindingReferenceV3Schema,
  ProviderPreparedRequestSchema,
  ProviderSubmissionSchema,
  ProviderDiagnosticRecordSchema,
  StageProviderBatchAdmissionDiagnosticSchema,
  type Sha256,
  Sha256Schema,
  type WorkItemId,
  type WorkItemSourcePath,
} from "../core/contracts.ts";
import {
  type AgentInstructionsConfig,
  AgentInstructionsConfigV3Schema,
  type HistoricalOrderConfig,
  HistoricalOrderConfigSchema,
  InstructionBindingReferenceSchema,
  InstructionBindingSchema,
  ProviderPreparedRequestV1Schema,
  ProviderSubmissionV1Schema,
  type LegacyOrderConfigV2,
  LegacyOrderConfigV2Schema,
  type LegacyOrderConfigV3,
  LegacyOrderConfigV3Schema,
  type LegacyPredecessorConfigV1,
  LegacyPredecessorConfigV1Schema,
  type OrderConfig,
  OrderConfigSchema,
} from "./legacy-codecs.ts";
import { assertInstructionCatalogIntegrity, shippedV3Configuration } from "../shell/agent-instructions-config.ts";
import { type InstallerConfigPublication, type InstallerConfigSnapshot, readOrderConfig } from "../shell/config.ts";
import {
  type InstallerManifestCustody,
  type InstallerManifestEffects,
  loadConfiguredProjects,
  prepareProjectRootForInstall,
} from "../shell/project.ts";
import { createWorkingTreeFileExclusive, readWorkingTreeFile } from "../shell/repository.ts";
import { formatRepairPromptId, openCodePromptId } from "../shell/opencode-turn.ts";
import { createRegularFileExclusive } from "../shell/file-write.ts";
import { ensureSupportedStateRoot, observeRunEvidenceBytes, sha256, sha256Text, statePaths } from "../shell/runtime.ts";
import {
  type InstallerDatabaseCustody,
  type LegacyDatabaseArchive,
  inspectDatabaseForInstall,
  migrateOrderDatabaseV5ToV6,
  readOrderV2MigrationStateForInstall,
} from "../shell/installer-database.ts";
import {
  loadApprovalsForWorkItem,
  loadCandidateReviewEvents,
  loadRunEvents,
  loadRunsForWorkItem,
  loadTaskStatesForApproval,
  loadWorkItems,
} from "../shell/sqlite.ts";
import { readWorkItemArchived, type ParsedWorkItemSource, readWorkItemSource } from "../shell/work-item-source.ts";

// --- Pure historical config canonicalization (installer-tool-only) ---

const canonicalDirectory = (value: string): string => {
  const canonical = realpathSync(value);
  if (!statSync(canonical).isDirectory()) throw new TypeError(`configured root is not a directory: ${value}`);
  return canonical;
};

const canonicalRoots = (values: readonly string[], requireNonEmpty: boolean): readonly string[] => {
  const roots = [...new Set(values.map(canonicalDirectory))].sort();
  if (requireNonEmpty && roots.length === 0) throw new TypeError("at least one repository root is required");
  return roots;
};

const canonicalStoredPath = (value: string): string => {
  const canonical = normalize(value);
  if (!canonical.startsWith("/") || canonical !== value) {
    throw new TypeError(`configured root must use canonical absolute path syntax: ${value}`);
  }
  return value;
};

const storedRoots = (values: readonly string[]): readonly string[] => {
  const roots = values.map(canonicalStoredPath);
  if (new Set(roots).size !== roots.length) throw new TypeError("configured roots must be unique");
  return roots;
};

const rootsOverlap = (left: string, right: string): boolean =>
  canonicalAbsolutePathIsWithinRoot(left, right) || canonicalAbsolutePathIsWithinRoot(right, left);

const assertDisjointRoots = (
  repositoryRoots: readonly string[],
  referenceRoots: readonly string[],
  stateRoot?: string,
): void => {
  const groups = [
    ...repositoryRoots.map((root) => ["target repository", root] as const),
    ...referenceRoots.map((root) => ["reference root", root] as const),
    ...(stateRoot === undefined ? [] : [["state root", stateRoot] as const]),
  ];
  for (let left = 0; left < groups.length; left += 1) {
    for (let right = left + 1; right < groups.length; right += 1) {
      const a = groups[left]!;
      const b = groups[right]!;
      if (rootsOverlap(a[1], b[1])) {
        throw new TypeError(`${a[0]} and ${b[0]} must be path-disjoint: ${a[1]} / ${b[1]}`);
      }
    }
  }
};

const assertLegacyStateRootDisjoint = (
  config: Readonly<{ repositoryRoots: readonly string[]; referenceRoots: readonly string[] }>,
  stateRoot: string,
): void => assertDisjointRoots(config.repositoryRoots, config.referenceRoots, realpathSync(stateRoot));

export const canonicalLegacyOrderConfig = (value: unknown): LegacyPredecessorConfigV1 => {
  const parsed = LegacyPredecessorConfigV1Schema.parse(value);
  const canonical = LegacyPredecessorConfigV1Schema.parse({
    version: 1,
    model: OpenCodeModelRefSchema.parse(parsed.model),
    repositoryRoots: canonicalRoots(parsed.repositoryRoots, true),
    referenceRoots: canonicalRoots(parsed.referenceRoots, false),
  });
  if (JSON.stringify(canonical) !== JSON.stringify(parsed)) {
    throw new TypeError("legacy config.json roots must remain canonical realpaths");
  }
  return canonical;
};

export const canonicalLegacyOrderConfigV4 = (stateRoot: string, value: unknown): OrderConfig => {
  const parsed = OrderConfigSchema.parse(value);
  const canonical = OrderConfigSchema.parse({
    version: 4,
    model: parsed.model,
    repositoryRoots: storedRoots(parsed.repositoryRoots),
    referenceRoots: storedRoots(parsed.referenceRoots),
  });
  assertLegacyStateRootDisjoint(canonical, stateRoot);
  if (JSON.stringify(canonical) !== JSON.stringify(parsed)) {
    throw new TypeError("config.json must preserve canonical stored path identities");
  }
  return canonical;
};

export const canonicalLegacyOrderConfigV3 = (stateRoot: string, value: unknown): LegacyOrderConfigV3 => {
  const parsed = LegacyOrderConfigV3Schema.parse(value);
  const canonical = LegacyOrderConfigV3Schema.parse({
    version: 3,
    model: OpenCodeModelRefSchema.parse(parsed.model),
    repositoryRoots: storedRoots(parsed.repositoryRoots),
    referenceRoots: storedRoots(parsed.referenceRoots),
  });
  assertLegacyStateRootDisjoint(canonical, stateRoot);
  if (JSON.stringify(canonical) !== JSON.stringify(parsed)) {
    throw new TypeError("legacy v3 config.json must preserve canonical stored path identities");
  }
  return canonical;
};

export const canonicalLegacyOrderConfigV2 = (stateRoot: string, value: unknown): LegacyOrderConfigV2 => {
  const parsed = LegacyOrderConfigV2Schema.parse(value);
  const targets = canonicalRoots(parsed.repositoryRoots, true);
  const references = canonicalRoots(parsed.referenceRoots, false);
  const sourceRoot = canonicalDirectory(parsed.workItemRoot);
  assertDisjointRoots(targets, references);
  const canonicalStateRoot = realpathSync(stateRoot);
  for (const root of [...targets, ...references, sourceRoot]) {
    if (rootsOverlap(root, canonicalStateRoot)) {
      throw new TypeError("legacy config.json roots must remain disjoint from state root");
    }
  }
  const canonical = LegacyOrderConfigV2Schema.parse({
    version: 2,
    model: OpenCodeModelRefSchema.parse(parsed.model),
    repositoryRoots: targets,
    referenceRoots: references,
    workItemRoot: sourceRoot,
  });
  if (JSON.stringify(canonical) !== JSON.stringify(parsed)) {
    throw new TypeError("legacy v2 config.json roots must remain canonical realpaths");
  }
  return canonical;
};

const statePathsConfig = (stateRoot: string): string => join(stateRoot, "config.json");

const readSnapshotOriginalConfigBytes = (stateRoot: string, snapshot: InstallerConfigSnapshot): Uint8Array | null => {
  const target = statePathsConfig(stateRoot);
  if (snapshot.target !== target) throw new TypeError("installer config snapshot belongs to another state root");
  const entry = lstatSync(target, { bigint: true, throwIfNoEntry: false });
  if (snapshot.original === null) {
    if (entry !== undefined) throw new TypeError(`installer config snapshot original is absent: ${target}`);
    return null;
  }
  if (entry === undefined || !entry.isFile()) {
    throw new TypeError(`installer config snapshot original is missing: ${target}`);
  }
  if (entry.dev !== snapshot.original.device || entry.ino !== snapshot.original.inode) {
    throw new TypeError(`installer config snapshot identity changed: ${target}`);
  }
  const descriptor = openSync(target, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const before = fstatSync(descriptor, { bigint: true });
    if (before.dev !== snapshot.original.device || before.ino !== snapshot.original.inode) {
      throw new TypeError(`installer config snapshot identity changed during read: ${target}`);
    }
    const bytes = new Uint8Array(readFileSync(descriptor));
    if (sha256(bytes) !== snapshot.original.sha256) {
      throw new TypeError(`installer config snapshot bytes changed: ${target}`);
    }
    return bytes;
  } finally {
    closeSync(descriptor);
  }
};

export const readOrderConfigForUpgrade = (stateRoot: string, admittedBytes?: Uint8Array): HistoricalOrderConfig => {
  const value: unknown = JSON.parse(
    new TextDecoder().decode(admittedBytes ?? readSnapshotOriginalConfigBytesUnchecked(stateRoot)),
  );
  const historical = HistoricalOrderConfigSchema.parse(value);
  switch (historical.version) {
    case 1:
      return canonicalLegacyOrderConfig(historical);
    case 2:
      return canonicalLegacyOrderConfigV2(stateRoot, historical);
    case 3:
      return canonicalLegacyOrderConfigV3(stateRoot, historical);
    case 4:
      return canonicalLegacyOrderConfigV4(stateRoot, historical);
  }
};

const readSnapshotOriginalConfigBytesUnchecked = (stateRoot: string): Uint8Array =>
  new Uint8Array(readFileSync(statePathsConfig(stateRoot)));

/** Version-only adoption: model/reference roots are evidence, never a productive default. */
export type HistoricalConfigAdoption = Readonly<{
  config: OrderConfigV5;
  legacyModel: OpenCodeModelRef | null;
  legacyReferenceRoots: readonly string[];
}>;

export const convertHistoricalConfigForAdoption = (historical: HistoricalOrderConfig): HistoricalConfigAdoption => ({
  config: OrderConfigV5Schema.parse({
    version: 5,
    repositoryRoots: historical.repositoryRoots,
    projectReferences: [],
  }),
  legacyModel: historical.model,
  // Historical paths are evidence. Resolve them only on explicit Project adoption.
  legacyReferenceRoots: storedRoots(historical.referenceRoots),
});

export const readLegacyOrderConfigV2ForInstall = (
  stateRoot: string,
  snapshot: InstallerConfigSnapshot,
): LegacyOrderConfigV2 | null => {
  const historical = readHistoricalFromSnapshot(stateRoot, snapshot);
  return historical?.version === 2 ? canonicalLegacyOrderConfigV2(stateRoot, historical) : null;
};

const readHistoricalFromSnapshot = (
  stateRoot: string,
  snapshot: InstallerConfigSnapshot,
): HistoricalOrderConfig | null => {
  const bytes = readSnapshotOriginalConfigBytes(stateRoot, snapshot);
  if (bytes === null) return null;
  const value: unknown = JSON.parse(new TextDecoder().decode(bytes));
  // A current v5 document is not historical input; it is admitted by the
  // ordinary current reader and needs no conversion.
  if (typeof value === "object" && value !== null && "version" in value && value.version === 5) return null;
  return readOrderConfigForUpgrade(stateRoot, bytes);
};

// --- Saved instruction adoption (installer-tool-only) ---

const agentInstructionsPath = (stateRoot: string): string => join(stateRoot, "agent-instructions.json");

const readSavedAgentInstructionsBytes = (stateRoot: string): Uint8Array | null => {
  const target = agentInstructionsPath(stateRoot);
  const entry = lstatSync(target, { bigint: true, throwIfNoEntry: false });
  if (entry === undefined) return null;
  if (!entry.isFile()) throw new TypeError(`agent-instructions.json must be a regular non-symlink file: ${target}`);
  const descriptor = openSync(target, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    const stat = fstatSync(descriptor);
    if (!stat.isFile()) throw new TypeError("agent-instructions.json must be a regular file");
    if ((stat.mode & 0o077) !== 0) throw new TypeError("agent-instructions.json must not grant group or other access");
    const opened = fstatSync(descriptor, { bigint: true });
    if (entry.dev !== opened.dev || entry.ino !== opened.ino || entry.mode !== opened.mode) {
      throw new TypeError(`agent-instructions.json changed during inspection: ${target}`);
    }
    return new Uint8Array(readFileSync(descriptor));
  } finally {
    closeSync(descriptor);
  }
};

import { parseAgentInstructionsConfig } from "./legacy-codecs.ts";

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

export type SavedAgentInstructionsPreimage = Readonly<{
  bytes: Uint8Array;
  sha256: Sha256;
  configuration: AgentInstructionsConfig | AgentInstructionsConfigV3;
}>;

export const readSavedAgentInstructionsForUpgrade = (stateRoot: string): SavedAgentInstructionsPreimage | null => {
  const bytes = readSavedAgentInstructionsBytes(stateRoot);
  if (bytes === null) return null;
  const value: unknown = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  return {
    bytes,
    sha256: Sha256Schema.parse(sha256(bytes)),
    configuration:
      typeof value === "object" && value !== null && "version" in value && value.version === 3
        ? AgentInstructionsConfigV3Schema.parse(value)
        : parseAgentInstructionsConfig(bytes),
  };
};

export type AgentInstructionsAdoption = Readonly<{
  config: AgentInstructionsConfigV3;
  legacyModelSelection: import("./legacy-codecs.ts").InstructionModelSelection | undefined;
}>;

export const convertAgentInstructionsForAdoption = (
  source: AgentInstructionsConfig | AgentInstructionsConfigV3,
): AgentInstructionsAdoption => {
  if (source.version === 3) {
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
    assertInstructionCatalogIntegrity(config, shipped);
    return { config, legacyModelSelection: undefined };
  }
  // Global edits have no proved Project owner. Keep their protected original
  // and expose only the shipped v3 baseline until an explicit Project Save.
  return { config: shippedV3Configuration(), legacyModelSelection: source.modelSelection };
};

// --- Legacy v2 WorkItem source scanning (installer-tool-only) ---

export const scanLegacyV2WorkItemSourcesForInstall = (legacyRoot: string): readonly ParsedWorkItemSource[] => {
  const canonical = canonicalRoot(legacyRoot);
  const paths: WorkItemSourcePath[] = [];
  const visit = (absolute: string): void => {
    for (const entry of readdirSync(absolute, { withFileTypes: true })) {
      const target = join(absolute, entry.name);
      if (entry.isSymbolicLink()) continue;
      if (entry.isDirectory()) {
        visit(target);
        continue;
      }
      if (!entry.isFile() || !entry.name.endsWith(".md")) continue;
      paths.push(WorkItemSourcePathSchema.parse(relative(canonical, target).split(sep).join("/")));
    }
  };
  visit(canonical);
  return paths.sort().map((path) => {
    try {
      return readWorkItemSource(canonical, path);
    } catch (error) {
      throw new TypeError(
        `legacy v2 WorkItem source is invalid: ${path}: ${error instanceof Error ? error.message : String(error)}`,
        { cause: error },
      );
    }
  });
};

import { WorkItemSourcePathSchema } from "../core/contracts.ts";

const canonicalRoot = (root: string): string => {
  const canonical = realpathSync(root);
  if (!statSync(canonical).isDirectory()) throw new TypeError("WorkItem root must be a directory");
  return canonical;
};

// --- Legacy v2 WorkItem/manifest migration (installer-tool-only) ---

const byteEqual = (left: Uint8Array, right: Uint8Array): boolean => {
  if (left.byteLength !== right.byteLength) return false;
  for (let index = 0; index < left.byteLength; index += 1) {
    if (left[index] !== right[index]) return false;
  }
  return true;
};

export const migrateRepositoryNativeV2StateForInstall = async (
  stateRoot: string,
  legacyConfig: LegacyOrderConfigV2,
  observeCopy: (path: string, created: boolean, expected: Uint8Array) => void,
): Promise<void> => {
  const currentConfig: OrderConfigV5 = readOrderConfig(stateRoot);
  const projects = await loadConfiguredProjects(currentConfig.repositoryRoots);
  const projectById = new Map(projects.map((project) => [project.manifest.projectId, project] as const));

  const legacySources = scanLegacyV2WorkItemSourcesForInstall(legacyConfig.workItemRoot);
  const duplicateIds = duplicateWorkItemSourceIds(legacySources);
  if (duplicateIds.length !== 0) {
    throw new TypeError(`v2→v3 migration found duplicate WorkItem ids: ${duplicateIds.join(", ")}`);
  }
  const sourceById = new Map(legacySources.map((source) => [source.metadata.id, source] as const));
  const migrationState = readOrderV2MigrationStateForInstall(stateRoot);
  const sourcePaths = new Map<string, WorkItemSourcePath>();
  const planned = new Map<
    string,
    Readonly<{ repositoryRoot: string; repositoryPath: RepositoryPath; bytes: Uint8Array }>
  >();

  const planCopy = (repositoryRoot: string, repositoryPath: RepositoryPath, bytes: Uint8Array): void => {
    const key = `${repositoryRoot}\0${repositoryPath}`;
    const prior = planned.get(key);
    if (prior !== undefined) {
      if (!byteEqual(prior.bytes, bytes)) {
        throw new TypeError(`v2→v3 migration maps different bytes to the same repository path: ${repositoryPath}`);
      }
      return;
    }
    const target = join(repositoryRoot, repositoryPath);
    if (existsSync(target)) {
      const stat = lstatSync(target);
      if (stat.isSymbolicLink() || !stat.isFile()) {
        throw new TypeError(`v2→v3 migration destination is not a regular file: ${repositoryPath}`);
      }
      if (!byteEqual(new Uint8Array(readFileSync(target)), bytes)) {
        throw new TypeError(`v2→v3 migration destination already exists with different bytes: ${repositoryPath}`);
      }
    }
    planned.set(key, { repositoryRoot, repositoryPath, bytes });
  };

  for (const source of legacySources) {
    const project = projectById.get(source.metadata.projectId);
    if (project === undefined) {
      throw new TypeError(`v2→v3 migration cannot resolve projectId: ${source.metadata.projectId}`);
    }
    planCopy(
      project.repositoryRoot,
      workItemDocumentPath(project.manifest.workItems.root, source.metadata.id, "SOURCE"),
      new TextEncoder().encode(source.markdown),
    );
  }

  for (const [workItem, lifecycleArtifacts] of migrationState) {
    const source = sourceById.get(workItem.id);
    if (source === undefined) {
      throw new TypeError(`v2→v3 migration is missing persisted WorkItem source: ${workItem.id}`);
    }
    if (
      source.path !== workItem.sourcePath ||
      source.sha256 !== workItem.sourceSha256 ||
      source.metadata.projectId !== workItem.projectId
    ) {
      throw new TypeError(`v2→v3 persisted WorkItem source projection is stale: ${workItem.id}`);
    }
    const project = projectById.get(workItem.projectId);
    if (project === undefined) {
      throw new TypeError(`v2→v3 migration cannot resolve project for WorkItem: ${workItem.id}`);
    }
    if (project.repositoryRoot !== workItem.repositoryRoot) {
      throw new TypeError(`v2→v3 migration repository does not match persisted WorkItem: ${workItem.id}`);
    }
    const sourcePath = workItemDocumentPath(project.manifest.workItems.root, workItem.id, "SOURCE");
    sourcePaths.set(workItem.id, sourcePath as WorkItemSourcePath);
    for (const artifact of lifecycleArtifacts) {
      if (
        artifact.role !== "R1" &&
        artifact.role !== "R2" &&
        artifact.role !== "DESIGN" &&
        artifact.role !== "PLAN" &&
        artifact.role !== "R3"
      ) {
        continue;
      }
      const bytes = readWorkingTreeFile(workItem.repositoryRoot, artifact.repositoryPath);
      if (sha256(bytes) !== artifact.sha256) {
        throw new TypeError(`v2→v3 lifecycle source bytes differ from current ArtifactRef: ${artifact.repositoryPath}`);
      }
      planCopy(
        project.repositoryRoot,
        workItemDocumentPath(project.manifest.workItems.root, workItem.id, artifact.role),
        bytes,
      );
    }
  }

  for (const copy of planned.values()) {
    const target = join(copy.repositoryRoot, copy.repositoryPath);
    const created = !existsSync(target);
    if (created) createWorkingTreeFileExclusive(copy.repositoryRoot, copy.repositoryPath, copy.bytes);
    observeCopy(target, created, copy.bytes);
    if (!byteEqual(readWorkingTreeFile(copy.repositoryRoot, copy.repositoryPath), copy.bytes)) {
      throw new TypeError(`v2→v3 repository copy failed read-back verification: ${copy.repositoryPath}`);
    }
  }

  const archivedById = new Map<WorkItemId, boolean>();
  for (const [workItem] of migrationState) {
    const project = projectById.get(workItem.projectId);
    if (project === undefined) {
      throw new TypeError(`v2→v3 migration cannot resolve archive project for WorkItem: ${workItem.id}`);
    }
    archivedById.set(
      workItem.id,
      readWorkItemArchived(project.repositoryRoot, project.manifest.workItems.root, workItem.id),
    );
  }
  void archivedById;
  // The SQLite v2→v3 projection is owned by the shell installer-database tool.
  const { migrateOrderDatabaseV2ToV3 } = await import("../shell/installer-database.ts");
  migrateOrderDatabaseV2ToV3(stateRoot, sourcePaths as ReadonlyMap<WorkItemId, WorkItemSourcePath>, archivedById);
};

// --- Legacy target-root admission (installer-tool-only) ---

const pathIsWithin = (parent: string, candidate: string): boolean => {
  const child = relative(parent, candidate);
  return child === "" || (!isAbsolute(child) && child !== ".." && !child.startsWith(`..${sep}`));
};

export const legacyTargetRootsForUpgrade = async (
  stateRoot: string,
  configuredRoots: readonly string[],
  onIncompleteDatabaseInspection: () => void,
  projectManifestCreated: (custody: InstallerManifestCustody) => void,
  manifestEffects?: InstallerManifestEffects,
): Promise<readonly string[]> => {
  const { readLegacyWorkItemRepositoryRootsForInstall } = await import("../shell/installer-database.ts");
  const observedRoots = readLegacyWorkItemRepositoryRootsForInstall(stateRoot, onIncompleteDatabaseInspection);
  for (const observed of observedRoots) {
    if (!configuredRoots.some((configured) => pathIsWithin(configured, observed))) {
      throw new TypeError(`legacy WorkItem repository lies outside the persisted v1 target roots: ${observed}`);
    }
  }
  const migrated = new Set<string>();
  // Only v1 predates the required manifest. Capture creation custody before
  // validation so a later root or historical membership failure rolls it back.
  for (const candidate of new Set([...configuredRoots, ...observedRoots])) {
    const exact = await prepareProjectRootForInstall(candidate, projectManifestCreated, manifestEffects);
    if (exact !== null) migrated.add(exact[0]);
    else if (observedRoots.includes(candidate))
      throw new TypeError("cannot prove original WorkItem repository: " + candidate);
  }
  const roots = [...migrated].sort();
  if (roots.length > 0) await loadConfiguredProjects(roots);
  return roots;
};

// --- Single stopped-only conversion entry ---

export type LegacyConversionInput = Readonly<{
  stateRoot: string;
  publication: InstallerConfigPublication;
  projectManifestCreated: (custody: InstallerManifestCustody) => void;
  manifestEffects?: InstallerManifestEffects | undefined;
  writeStdout: (value: string) => void;
  onIncompleteDatabaseInspection: () => void;
}>;

export type LegacyConversionResult = Readonly<{
  converted: boolean;
  configConverted: boolean;
  legacyV2Config: LegacyOrderConfigV2 | null;
  roots: readonly string[];
  legacyModel: OpenCodeModelRef | null;
  legacyReferenceRoots: readonly string[];
  instructions: Readonly<{ configuration: AgentInstructionsConfigV3; expectedSha256: Sha256 }> | null;
}>;

/**
 * The one stopped-only conversion entry. It converts historical config and
 * instruction bytes into the strict current formats, materializing immutable
 * SHA readback at every write. The caller then runs ordinary current guided
 * setup. SQLite and WorkItem conversions are exposed as the dedicated owners
 * above and joined to the same installer custody by the sole invoker.
 */
export const convertLegacyStateForInstall = async (input: LegacyConversionInput): Promise<LegacyConversionResult> => {
  ensureSupportedStateRoot(input.stateRoot);

  // P6 §35.12: configuration and saved instructions carry INDEPENDENT versions.
  // A current v5 config must never bypass conversion of persisted v1/v2
  // instructions merely because the config is already current. Convert only the
  // components that actually have a proved, supported predecessor format; an
  // already-current v5/v3 component is left byte-identical.
  const historical = readHistoricalFromSnapshot(input.stateRoot, input.publication.snapshot);
  let legacyV2Config: LegacyOrderConfigV2 | null = null;
  let roots: readonly string[] = [];
  let legacyModel: OpenCodeModelRef | null = null;
  let legacyReferenceRoots: readonly string[] = [];
  let configConverted = false;

  if (historical !== null) {
    configConverted = true;
    legacyV2Config = historical.version === 2 ? canonicalLegacyOrderConfigV2(input.stateRoot, historical) : null;
    const adoption = convertHistoricalConfigForAdoption(historical);
    roots = adoption.config.repositoryRoots;
    if (historical.version === 1) {
      roots = await legacyTargetRootsForUpgrade(
        input.stateRoot,
        historical.repositoryRoots,
        input.onIncompleteDatabaseInspection,
        input.projectManifestCreated,
        input.manifestEffects,
      );
    }
    legacyModel = adoption.legacyModel;
    legacyReferenceRoots = adoption.legacyReferenceRoots;
  }

  // Read instructions independently of the config version. A current v3
  // document without predecessor definitions needs no write. An unprovable or
  // unsupported document throws here, refusing conversion while the original
  // bytes, SHA and rollback custody remain intact. No historical global model,
  // workflow, prompt, skill or reference grant is adopted into a Project here.
  const preimage = readSavedAgentInstructionsForUpgrade(input.stateRoot);
  let instructions: LegacyConversionResult["instructions"] = null;
  if (preimage !== null) {
    const configuration = convertAgentInstructionsForAdoption(preimage.configuration).config;
    if (canonicalJson(configuration) !== canonicalJson(preimage.configuration))
      instructions = { configuration, expectedSha256: preimage.sha256 };
  }

  const converted = configConverted || instructions !== null;
  input.writeStdout(`Order configuration: ${configConverted ? "CONVERT_PROVED" : "RETAIN_CURRENT"}\n`);
  input.writeStdout(`Agent instructions: ${instructions === null ? "RETAIN_CURRENT" : "CONVERT_PROVED"}\n`);
  if (configConverted || (preimage !== null && preimage.configuration.version !== 3))
    input.writeStdout(
      "OPERATOR_ADOPTION_REQUIRED: confirm each Project’s model, workflow and reference grants in Project configuration.\n",
    );
  return {
    converted,
    configConverted,
    legacyV2Config,
    roots,
    legacyModel,
    legacyReferenceRoots,
    instructions,
  };
};

const historicalProviderProof = (
  run: Run,
  events: readonly RunEvent[],
  chainEvents: readonly RunEvent[],
  root: HistoricalRunProvenanceV1["originalRoot"],
  expected: OpenCodeModelRef | undefined,
  read: (ref: EvidenceRef) => Uint8Array,
): Pick<HistoricalRunProvenanceV1, "providerEvidence" | "modelProof"> => {
  const captures = new Map<string, { ref: EvidenceRef; sequence: number }>();
  for (const { event, sequence } of events) {
    if (event.tag !== "PROVIDER_DIAGNOSTICS_RECORDED") continue;
    for (const ref of event.evidence) {
      if (!ref.relativePath.startsWith("provider/")) continue;
      if (captures.has(ref.relativePath)) throw new TypeError("ambiguous provider capture");
      captures.set(ref.relativePath, { ref, sequence });
    }
  }
  type Original = HistoricalRunProvenanceV1["originalRoot"];
  const originals: Original[] = [];
  const witnesses: Original[] = [];
  let model = expected;
  let session = run.providerSessionId;
  const agree = (claim: OpenCodeModelRef | undefined) => {
    if (claim === undefined) return;
    if (model !== undefined && canonicalJson(model) !== canonicalJson(claim))
      throw new TypeError("conflicting retained model claims");
    model = claim;
  };
  const qualify = (ref: EvidenceRef, kind: Original["kind"], witness = false) => {
    const original = { runId: run.id, ref, kind };
    originals.push(original);
    if (witness) witnesses.push(original);
  };
  const decode = (ref: EvidenceRef): unknown => JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(read(ref)));
  const triggers = events.filter((event) => isProviderTurnTrigger(run, event, chainEvents));
  for (const trigger of triggers) {
    const prompt = openCodePromptId(run, trigger.id);
    const diagnostic = captures.get(`provider/${prompt}/diagnostic.json`);
    let last = trigger.sequence;
    let confirmed = false;
    let repaired = false;
    for (const kind of ["PRODUCTIVE", "FORMAT_REPAIR"] as const) {
      const repair = kind === "FORMAT_REPAIR";
      const id = repair ? formatRepairPromptId(prompt) : prompt;
      const path = `provider/${id}/`;
      const prepared = captures.get(path + "prepared.json");
      if (!prepared) continue;
      if (repair && !confirmed) throw new TypeError("repair lacks confirmed productive submission");
      repaired = repair;
      const request = captures.get(path + "request.txt");
      const raw = decode(prepared.ref);
      const record = ProviderPreparedRequestSchema.safeParse(raw);
      const value = record.success ? record.data : ProviderPreparedRequestV1Schema.parse(raw);
      if (
        value.runId !== run.id ||
        value.rootRunId !== root.runId ||
        value.bindingSha256 !== root.ref.sha256 ||
        value.triggeringRunEventId !== trigger.id ||
        value.kind !== kind ||
        value.promptId !== id ||
        (session !== null && value.providerSessionId !== session) ||
        !request ||
        request.sequence !== prepared.sequence ||
        prepared.sequence <= last ||
        canonicalJson(request.ref) !== canonicalJson(value.request) ||
        read(request.ref).length === 0 ||
        triggers.some((other) => other.sequence > trigger.sequence && other.sequence < prepared.sequence)
      )
        throw new TypeError("prepared request does not prove exact trigger, request, binding and session");
      session = value.providerSessionId;
      agree(value.model);
      if (value.version === 2) agree(value.admittedModel);
      qualify(request.ref, repair ? "REPAIR" : "PREPARED");
      qualify(prepared.ref, repair ? "REPAIR" : "PREPARED", value.version === 2);
      last = prepared.sequence;
      confirmed = false;
      const submitted = captures.get(path + "submitted.json");
      const uncertain = captures.get(path + "submission-unconfirmed.json");
      if (submitted && uncertain) throw new TypeError("competing provider submission markers");
      const marker = submitted ?? uncertain;
      if (!marker) continue;
      const bytes = decode(marker.ref);
      const current = ProviderSubmissionSchema.safeParse(bytes);
      const submission = current.success ? current.data : ProviderSubmissionV1Schema.parse(bytes);
      if (
        submission.runId !== run.id ||
        submission.promptId !== id ||
        submission.preparedSha256 !== prepared.ref.sha256 ||
        marker.sequence <= last ||
        submission.status !== (submitted ? "CONFIRMED" : "UNCONFIRMED")
      )
        throw new TypeError("provider submission lineage changed");
      if (submission.version === 1) agree(submission.model);
      confirmed = submitted !== undefined;
      last = marker.sequence;
      // A confirmed v1 submission carrying its original selected model is
      // independent session evidence. A submission lacking a model, an
      // unconfirmed marker and a repair never manufacture that witness.
      const sessionWitness = !repair && confirmed && submission.version === 1 && submission.model !== undefined;
      qualify(marker.ref, repair ? "REPAIR" : sessionWitness ? "SESSION" : "SUBMITTED", sessionWitness);
    }
    if (diagnostic) {
      const value = ProviderDiagnosticRecordSchema.parse(decode(diagnostic.ref));
      const success = value.outcome === "SUCCEEDED";
      if (
        value.promptId !== prompt ||
        diagnostic.sequence <= last ||
        (session !== null && value.providerSessionId !== session) ||
        (repaired && !value.formatRepairAttempted) ||
        (success &&
          (!confirmed ||
            value.failurePhase !== null ||
            value.exceptionMessage !== null ||
            value.formatRepairAttempted !== repaired ||
            value.formatRepairSucceeded !== (repaired ? true : null)))
      )
        throw new TypeError("diagnostic cannot prove its exact provider turn");
      session = value.providerSessionId;
      if (success) agree(OpenCodeModelRefSchema.parse({ providerID: value.providerId, id: value.modelId }));
      qualify(diagnostic.ref, "DIAGNOSTIC", success);
      const stderr = captures.get(`provider/${prompt}/stderr.txt`);
      if (stderr) {
        if (stderr.sequence !== diagnostic.sequence) throw new TypeError("foreign diagnostic stderr");
        read(stderr.ref);
        qualify(stderr.ref, "DIAGNOSTIC");
      }
      last = diagnostic.sequence;
    }
    if (triggers.some((other) => other.sequence > trigger.sequence && other.sequence < last))
      throw new TypeError("provider capture crosses a later turn trigger");
  }
  for (const [path, capture] of captures) {
    if (originals.some((item) => item.ref.relativePath === path)) continue;
    if (
      triggers.some(
        (event) =>
          path === `provider/${event.id}/order-stage-batch-admission.json` && event.sequence < capture.sequence,
      )
    ) {
      StageProviderBatchAdmissionDiagnosticSchema.parse(decode(capture.ref));
      qualify(capture.ref, "DIAGNOSTIC");
    } else throw new TypeError("unproved or unsupported provider evidence: " + path);
  }
  const compare = (a: Original, b: Original): number => {
    const order = captures.get(a.ref.relativePath)!.sequence - captures.get(b.ref.relativePath)!.sequence;
    if (order !== 0) return order;
    if (a.kind !== b.kind) return a.kind < b.kind ? -1 : 1;
    return a.ref.relativePath < b.ref.relativePath ? -1 : a.ref.relativePath > b.ref.relativePath ? 1 : 0;
  };
  return {
    providerEvidence: originals.sort(compare),
    modelProof:
      witnesses.length > 0 && model !== undefined
        ? {
            status: "PROVED",
            model,
            source: witnesses.some((item) => item.kind === "DIAGNOSTIC")
              ? "CONFIRMED_DIAGNOSTIC"
              : witnesses.some((item) => item.kind === "SESSION")
                ? "CONFIRMED_SESSION"
                : "PREPARED",
            evidence: witnesses.sort(compare),
          }
        : { status: "UNKNOWN", reason: model === undefined ? "NEVER_RECORDED" : "NO_CONFIRMED_SELECTION" },
  };
};

const historicalCarriers = (
  database: Parameters<typeof loadWorkItems>[0],
  stateRoot: string,
  projects: Awaited<ReturnType<typeof loadConfiguredProjects>>,
): HistoricalRunProvenanceV1[] => {
  const result: HistoricalRunProvenanceV1[] = [];
  const read = (id: RunId, ref: EvidenceRef): Uint8Array => {
    const bytes = observeRunEvidenceBytes(stateRoot, id, ref.relativePath);
    if (bytes === null || sha256(bytes) !== ref.sha256) throw new TypeError("missing or corrupt original evidence");
    return bytes;
  };
  const decode = (id: RunId, ref: EvidenceRef): unknown =>
    JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(read(id, ref)));
  let visited = 0;
  for (const item of loadWorkItems(database)) {
    const runs = loadRunsForWorkItem(database, item.id);
    if (!runs.length) continue;
    if (
      projects.filter((row) => row.manifest.projectId === item.projectId && row.repositoryRoot === item.repositoryRoot)
        .length !== 1
    )
      throw new TypeError("cannot prove registered Project for " + item.id);
    const all = runs.flatMap((run) => [...orderedEvents(run, loadRunEvents(database, run.id))]);
    const capture = (id: RunId, path: string) => {
      const refs = all.flatMap(({ runId, event }) =>
        runId === id && event.tag === "PROVIDER_DIAGNOSTICS_RECORDED"
          ? event.evidence.filter((ref) => ref.relativePath === path)
          : [],
      );
      if (refs.length > 1) throw new TypeError("ambiguous original binding capture");
      return refs[0];
    };
    for (const run of runs) {
      visited++;
      const direct = capture(run.id, "instructions/binding.json");
      const link = capture(run.id, "instructions/binding-reference.json");
      if (!!direct === !!link) throw new TypeError("expected exactly one binding or reference for " + run.id);
      const raw = decode(run.id, (direct ?? link)!);
      const events = all.filter((event) => event.runId === run.id);
      const task = run.executionTaskId;
      const approval =
        task === null
          ? null
          : loadApprovalsForWorkItem(database, item.id).filter((candidate) =>
              loadTaskStatesForApproval(database, candidate.id).some(([id]) => id === task),
            );
      if (
        (task === null) !== (run.role === "STAGE") ||
        (approval !== null && (approval.length !== 1 || approval[0]?.baselineCommit !== run.baselineCommit))
      )
        throw new TypeError("historical Run lacks exact Approval membership");
      const approvalId = approval?.[0]?.id ?? null;
      const chain = runs.filter((other) => other.executionTaskId === task);
      const chainEvents = all.filter((event) => chain.some((member) => member.id === event.runId));
      const qa =
        approvalId !== null &&
        linkedSubmission(run, chain, chainEvents, loadCandidateReviewEvents(database, approvalId)) !== null;
      const kind = workItemKindForSchema(item.schemaId);
      const current = direct
        ? InstructionBindingV3Schema.safeParse(raw)
        : InstructionBindingReferenceV3Schema.safeParse(raw);
      if (current.success) {
        const value = current.data;
        if (
          value.runId !== run.id ||
          value.workItemId !== item.id ||
          value.projectId !== item.projectId ||
          value.repositoryRoot !== item.repositoryRoot
        )
          throw new TypeError("foreign current binding");
        const binding =
          "methods" in value
            ? value
            : (() => {
                const roots = chain.filter((candidate) => {
                  const found = capture(candidate.id, "instructions/binding.json");
                  return (
                    candidate.attempt < run.attempt && found && canonicalJson(found) === canonicalJson(value.binding)
                  );
                });
                const source = roots[0];
                if (
                  task === null ||
                  roots.length !== 1 ||
                  !source ||
                  source.stage !== run.stage ||
                  source.baselineCommit !== run.baselineCommit ||
                  value.role !== run.role ||
                  value.stage !== run.stage ||
                  value.kind !== kind ||
                  value.qa !== qa
                )
                  throw new TypeError("current reference lacks an exact earlier task root");
                const retained = InstructionBindingV3Schema.parse(decode(source.id, value.binding));
                if (retained.runId !== source.id) throw new TypeError("current reference root mismatch");
                return retained;
              })();
        const selected = binding.methods.find(
          (method) =>
            method.kind === kind && method.stage === run.stage && method.role === run.role && method.qa === qa,
        );
        if (
          binding.approvalId !== approvalId ||
          binding.executionTaskId !== task ||
          binding.baselineCommit !== run.baselineCommit ||
          (binding.origin === "NEW_STAGE") !== (task === null) ||
          !selected ||
          ("binding" in value &&
            (value.modelOrigin !== selected.modelOrigin ||
              canonicalJson(value.model) !== canonicalJson(selected.model)))
        )
          throw new TypeError("current Run does not prove its retained Project method");
        requireBindingMethods(binding, kind, run.stage, sha256Text);
        continue;
      }
      const reference = link ? InstructionBindingReferenceSchema.parse(raw) : null;
      const root = reference === null ? run : chain.find((candidate) => candidate.id === reference.rootRunId);
      if (
        !root ||
        root.baselineCommit !== run.baselineCommit ||
        root.stage !== run.stage ||
        (reference &&
          (root.attempt >= run.attempt ||
            reference.runId !== run.id ||
            reference.workItemId !== item.id ||
            reference.approvalId !== approvalId ||
            reference.executionTaskId !== task ||
            reference.role !== run.role ||
            reference.stage !== run.stage ||
            reference.kind !== kind ||
            reference.qa !== qa))
      )
        throw new TypeError("foreign or noncausal historical binding reference");
      const rootRef = capture(root.id, "instructions/binding.json");
      if (!rootRef || (reference && canonicalJson(reference.binding) !== canonicalJson(rootRef)))
        throw new TypeError("required original root is missing or disputed");
      const binding = InstructionBindingSchema.parse(decode(root.id, rootRef));
      if (
        binding.runId !== root.id ||
        binding.workItemId !== item.id ||
        binding.executionTaskId !== task ||
        binding.approvalId !== approvalId ||
        binding.baselineCommit !== run.baselineCommit ||
        (binding.origin === "NEW_STAGE") !== (run.role === "STAGE") ||
        binding.methods.some((method) =>
          [method.prompt, ...method.skills].some((part) => sha256Text(part.markdown) !== part.sha256),
        )
      )
        throw new TypeError("invalid historical root identity or method hash");
      if (binding.legacyPredecessorRunId !== null) {
        const prior = chain.find((candidate) => candidate.id === binding.legacyPredecessorRunId);
        if (
          !prior ||
          prior.attempt >= root.attempt ||
          prior.stage !== root.stage ||
          (binding.legacyTriggerEventId !== null &&
            binding.legacyTriggerEventId !== prior.triggerEventId &&
            !chainEvents.some((event) => event.runId === prior.id && event.id === binding.legacyTriggerEventId))
        )
          throw new TypeError("historical binding has an unproved predecessor or trigger");
      } else if (binding.legacyTriggerEventId !== null || binding.origin === "LEGACY_FIRST_ADMISSION")
        throw new TypeError("historical binding is missing its claimed predecessor");
      if (
        run.triggerEventId !== null &&
        !chainEvents.some(
          (event) =>
            event.id === run.triggerEventId &&
            chain.some((member) => member.id === event.runId && member.attempt < run.attempt),
        )
      )
        throw new TypeError("historical Run has a foreign trigger");
      const methods = binding.methods.filter(
        (method) => method.kind === kind && method.stage === run.stage && method.role === run.role && method.qa === qa,
      );
      if (methods.length !== 1) throw new TypeError("historical method membership is not unique");
      const method = methods[0]!;
      const selected = reference?.version === 2 ? reference.model : method.model;
      if (method.model && canonicalJson(method.model) !== canonicalJson(selected))
        throw new TypeError("binding and reference model conflict");
      const originalRoot = { runId: root.id, kind: "ROOT" as const, ref: rootRef };
      result.push(
        HistoricalRunProvenanceV1Schema.parse({
          kind: "HISTORICAL_NONPRODUCTIVE",
          version: 1,
          runId: run.id,
          workItemId: item.id,
          projectId: item.projectId,
          repositoryRoot: item.repositoryRoot,
          approvalId,
          executionTaskId: task,
          stage: run.stage,
          role: run.role,
          attempt: run.attempt,
          baselineCommit: run.baselineCommit,
          triggerEventId: run.triggerEventId,
          rootRunId: root.id,
          originalRoot,
          originalReference: link ? { runId: run.id, kind: "REFERENCE", ref: link } : null,
          ...historicalProviderProof(run, events, chainEvents, originalRoot, selected, (ref) => read(run.id, ref)),
        }),
      );
    }
  }
  if (visited !== database.query("SELECT id FROM runs;").all().length) throw new TypeError("unowned historical Run");
  return result;
};

export const preflightDatabaseV5 = async (
  stateRoot: string,
  roots: readonly string[],
  onIncompleteRestore: () => void,
): Promise<void> => {
  const projects = await loadConfiguredProjects(roots);
  const version = inspectDatabaseForInstall(stateRoot, onIncompleteRestore, (database) => {
    for (const carrier of historicalCarriers(database, stateRoot, projects)) {
      const prior = observeRunEvidenceBytes(stateRoot, carrier.runId, HISTORICAL_PROVENANCE_PATH);
      if (prior !== null && !byteEqual(prior, new TextEncoder().encode(canonicalJson(carrier) + "\n")))
        throw new TypeError("historical carrier already exists with different bytes");
    }
  });
  if (version !== 5) throw new TypeError("database version changed during provenance preflight");
};

export const migrateDatabaseV5ToV6 = async (
  archive: LegacyDatabaseArchive,
  candidates: Parameters<typeof migrateOrderDatabaseV5ToV6>[1],
  observeCarrier: (path: string, created: boolean, expected: Uint8Array) => void,
): Promise<void> => {
  const { stateRoot } = archive;
  try {
    const projects = await loadConfiguredProjects(readOrderConfig(stateRoot).repositoryRoots);
    migrateOrderDatabaseV5ToV6(archive, candidates, (database) => {
      const anchors = new Map<RunId, Sha256>();
      const carriers = historicalCarriers(database, stateRoot, projects);
      for (const carrier of carriers) {
        const id = carrier.runId;
        const path = HISTORICAL_PROVENANCE_PATH;
        const bytes = new TextEncoder().encode(canonicalJson(carrier) + "\n");
        // The proved original binding or reference already owns this directory.
        // An existing carrier is never claimed as an invocation-created file.
        const prior = observeRunEvidenceBytes(stateRoot, id, path);
        const target = join(statePaths(stateRoot).evidence, id, path);
        const digest = prior === null ? createRegularFileExclusive(target, bytes) : sha256(prior);
        observeCarrier(target, prior === null, bytes);
        const persisted = observeRunEvidenceBytes(stateRoot, id, path);
        if (persisted === null || sha256(persisted) !== digest || digest !== sha256(bytes))
          throw new TypeError("historical evidence readback failed");
        anchors.set(id, digest);
      }
      return anchors;
    });
  } catch (error) {
    throw new TypeError(
      "BLOCK_UNPROVABLE: cannot establish SQLite v6 Run provenance. Preserve the prior installation and restore original evidence. " +
        String(error),
      { cause: error },
    );
  }
};

export type { InstallerDatabaseCustody, LegacyDatabaseArchive };
