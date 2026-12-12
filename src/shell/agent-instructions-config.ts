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

/**
 * D05.7 residual competency dispositions. The two unchanged local paragraphs
 * were substantively re-authored from Order's canonical Workbench authority;
 * no upstream text, licence or provenance was copied or invented. D05.6 actual
 * method-quality qualification remains a separate final-acceptance obligation.
 */
export const RESIDUAL_COMPETENCY_DISPOSITIONS = [
  {
    skillId: "ux-design",
    competency: "UX design",
    status: "AUTHORED_LOCALLY",
    basis: [
      "GW-DOC-WORKBENCH-UX-V2 §§3, 11.4A, 11.5–11.6, 11.7–11.13, 12, 13, 18, 19, 21",
      "GW-DOC-WORKBENCH-THEME-V1",
      "GW-DOC-TECHNICAL-ARCHITECTURE §Browser UI / §UI primitive ownership",
      "R1 research.md UX/UI design screening; W3C WCAG 2.2 used as reference only, not copied",
    ],
    disposition:
      "Original paragraph was unchanged. Re-authored from Order's own Workbench state, information-class, interaction-space, responsive and accessibility authority; R1 prior art is reference-only and no source-backed provenance is claimed.",
  },
  {
    skillId: "ui-engineering",
    competency: "UI engineering",
    status: "AUTHORED_LOCALLY",
    basis: [
      "GW-DOC-TECHNICAL-ARCHITECTURE §§3, 6, 7, 17 and §UI primitive ownership",
      "GW-DOC-WORKBENCH-COMPONENT-ARCHITECTURE-V2 §§7–8/8.16–8.17",
      "GW-DOC-WORKBENCH-THEME-V1 §§4/6–13",
      "GW-DOC-WORKBENCH-UX-V2 §§18–19",
      "GW-DOC-EXTERNAL-FACTS pinned Astryx public component/token evidence",
      "GW-DOC-VALIDATION-STANDARD-V1",
    ],
    disposition:
      "R1 screened Vercel React best practices and web-design-guidelines; the inspected guidelines fetched mutable rules at invocation and were rejected as raw execution. Re-authored from Order's canonical component/theme ownership; no upstream text or licence copied.",
  },
] as const;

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
  const baseline = new Set(shipped.skills.filter((skill) => !skill.id.startsWith("moka/")).map((skill) => skill.id));
  const shippedIds = new Set(shipped.skills.map((skill) => skill.id));
  const catalog = readAgentSkillLibrary();
  const curated = new Set(catalog.records.map((record) => record.sourceId));
  const present = new Set(candidate.skills.map((skill) => skill.id));
  for (const id of new Set([...baseline, ...shippedIds])) {
    if (!present.has(id)) throw new TypeError(`agent-instructions preserves the existing skill: ${id}`);
  }
  for (const skill of candidate.skills) {
    if (baseline.has(skill.id)) continue;
    if (
      /^local\/[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(skill.id) &&
      skill.origin.kind === "LOCAL"
    )
      continue;
    if (!curated.has(skill.id)) {
      throw new TypeError(`agent-instructions references an unqualified skill: ${skill.id}`);
    }
    if (!shippedIds.has(skill.id) && (skill.origin.kind !== "CURATED" || skill.origin.sourceId !== skill.id)) {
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
