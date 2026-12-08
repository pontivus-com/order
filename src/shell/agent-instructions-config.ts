import { closeSync, constants, fstatSync, lstatSync, openSync, readFileSync } from "node:fs";
import { join } from "node:path";

import {
  assignmentKey,
  parseAgentInstructionsConfig,
  serializeAgentInstructionsConfig,
  validateSkillSourceRecords,
} from "../core/agent-instructions.ts";
import {
  type AgentInstructionsConfig,
  AgentInstructionsConfigSchema,
  type AgentInstructionsConfigV2,
  type AgentInstructionsState,
  AgentInstructionsStateSchema,
  type CuratedSkillSourceRecord,
  type InstructionSkillV2,
  OpenCodeModelRefSchema,
  type Sha256,
  Sha256Schema,
  type SkillLibrarySourceCatalog,
  SkillLibrarySourceCatalogSchema,
} from "../core/contracts.ts";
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

const stateFromBytes = (configuration: AgentInstructionsConfig, bytes: Uint8Array): AgentInstructionsState =>
  AgentInstructionsStateSchema.parse({
    configuration,
    sha256: sha256(bytes),
  });

/**
 * D05.3a: preserve saved skill identities; new local definitions use the
 * application-owned local/ namespace and explicit LOCAL origin. New curated
 * definitions must match the immutable reviewed source. Existing definitions
 * retain their origin and remain locally editable.
 */
export const assertInstructionCatalogIntegrity = (
  candidate: AgentInstructionsConfig,
  adopted: AgentInstructionsConfig = parseAgentInstructionsConfig(shippedAgentInstructionsBytes()),
): void => {
  const shipped = parseAgentInstructionsConfig(shippedAgentInstructionsBytes());
  const baseline = new Set(shipped.skills.filter((skill) => !skill.id.startsWith("moka/")).map((skill) => skill.id));
  const adoptedIds = new Set(adopted.skills.map((skill) => skill.id));
  const catalog = readAgentSkillLibrary();
  const curated = new Set(catalog.records.map((record) => record.sourceId));
  const present = new Set(candidate.skills.map((skill) => skill.id));
  for (const id of new Set([...baseline, ...adoptedIds])) {
    if (!present.has(id)) throw new TypeError(`agent-instructions preserves the existing skill: ${id}`);
  }
  const additions: InstructionSkillV2[] = [];
  for (const skill of candidate.skills) {
    const origin = "origin" in skill ? skill.origin : { kind: "LOCAL" as const };
    const priorOrigin =
      adopted.version === 2
        ? adopted.skills.find((item) => item.id === skill.id)?.origin
        : adoptedIds.has(skill.id)
          ? { kind: "LOCAL" as const }
          : undefined;
    if (
      priorOrigin !== undefined &&
      (origin.kind !== priorOrigin.kind ||
        (origin.kind === "CURATED" && priorOrigin.kind === "CURATED" && origin.sourceId !== priorOrigin.sourceId))
    ) {
      throw new TypeError(`agent-instructions preserves skill origin: ${skill.id}`);
    }
    if (baseline.has(skill.id)) continue;
    if (
      /^local\/[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(skill.id) &&
      "origin" in skill &&
      origin.kind === "LOCAL"
    )
      continue;
    if (!curated.has(skill.id)) {
      throw new TypeError(`agent-instructions references an unqualified skill: ${skill.id}`);
    }
    if (adoptedIds.has(skill.id)) continue;
    if (!("origin" in skill) || skill.origin.kind !== "CURATED" || skill.origin.sourceId !== skill.id) {
      throw new TypeError(`new curated skill requires an exact reviewed origin: ${skill.id}`);
    }
    additions.push(skill);
  }
  if (additions.length !== 0) {
    const scoped: AgentInstructionsConfigV2 = {
      version: 2,
      skills: additions,
      prompts: candidate.prompts,
      assignments: candidate.assignments,
      ...(candidate.modelSelection === undefined ? {} : { modelSelection: candidate.modelSelection }),
    };
    validateSkillSourceRecords(scoped, catalog, sha256Text);
  }
};

/** Prompt IDs and assignment keys are fixed v1 identities; skill IDs follow the reviewed catalog. */
const assertFixedInstructionInventory = (
  candidate: AgentInstructionsConfig,
  shipped: AgentInstructionsConfig,
  adopted: AgentInstructionsConfig = shipped,
): void => {
  const ids = (values: readonly { id: string }[]): string =>
    [...values]
      .map((value) => value.id)
      .sort()
      .join("\n");
  const keys = (values: AgentInstructionsConfig["assignments"]): string =>
    [...values].map(assignmentKey).sort().join("\n");
  if (ids(candidate.prompts) !== ids(shipped.prompts) || keys(candidate.assignments) !== keys(shipped.assignments)) {
    throw new TypeError("agent-instructions prompt identities and assignment keys are fixed");
  }
  assertInstructionCatalogIntegrity(candidate, adopted);
};

/**
 * D06.1: an optional `modelSelection.assignmentModels` entry is effective only
 * when its exact key tuple names an existing D05.7 assignment, and each key may
 * appear at most once. The strict schema owns shape/unknown-field validation;
 * this owner additionally proves reference integrity on every load and save.
 * Absence is plain inheritance and never rewrites the shipped D05.7 bytes.
 */
const assertModelSelectionIntegrity = (configuration: AgentInstructionsConfig): void => {
  const withSelection = configuration as AgentInstructionsConfig & {
    modelSelection?: {
      assignmentModels?: readonly {
        kind: string;
        stage: string;
        role: string;
        qa: boolean;
        model: unknown;
      }[];
    };
  };
  const entries = withSelection.modelSelection?.assignmentModels;
  if (entries === undefined) return;
  const admitted = new Set(configuration.assignments.map(assignmentKey));
  const seen = new Set<string>();
  for (const entry of entries) {
    const key = `${entry.kind}/${entry.stage}/${entry.role}/${entry.qa ? "QA" : "ORDINARY"}`;
    if (seen.has(key)) {
      throw new TypeError("duplicate model selection assignment key");
    }
    seen.add(key);
    if (!admitted.has(key)) {
      throw new TypeError(`model selection references an unadmitted assignment: ${key}`);
    }
    OpenCodeModelRefSchema.parse(entry.model);
  }
};

export const readAgentInstructionsState = (stateRoot: string): AgentInstructionsState => {
  const shipped = parseAgentInstructionsConfig(shippedAgentInstructionsBytes());
  const saved = readSavedAgentInstructionsBytes(stateRoot);
  if (saved !== null) {
    const configuration = parseAgentInstructionsConfig(saved);
    assertFixedInstructionInventory(configuration, shipped, configuration);
    assertModelSelectionIntegrity(configuration);
    return stateFromBytes(configuration, saved);
  }
  // A fresh install has no stored bytes; its identity is the exact shipped file bytes.
  const shippedBytes = shippedAgentInstructionsBytes();
  const shippedConfiguration = parseAgentInstructionsConfig(shippedBytes);
  assertModelSelectionIntegrity(shippedConfiguration);
  return stateFromBytes(shippedConfiguration, shippedBytes);
};

export const writeAgentInstructionsExpected = (
  stateRoot: string,
  expectedSha256: Sha256,
  configuration: AgentInstructionsConfig,
): AgentInstructionsState | null => {
  ensureSupportedStateRoot(stateRoot);
  const expected = Sha256Schema.parse(expectedSha256);
  const shipped = parseAgentInstructionsConfig(shippedAgentInstructionsBytes());
  const savedBytes = readSavedAgentInstructionsBytes(stateRoot);
  const adopted = savedBytes === null ? shipped : parseAgentInstructionsConfig(savedBytes);
  assertFixedInstructionInventory(configuration, shipped, adopted);
  const canonical = AgentInstructionsConfigSchema.parse(configuration);
  assertModelSelectionIntegrity(canonical);
  const bytes = new TextEncoder().encode(serializeAgentInstructionsConfig(canonical));
  parseAgentInstructionsConfig(bytes);

  const target = agentInstructionsPath(stateRoot);
  if (readSavedAgentInstructionsBytes(stateRoot) === null) {
    if (readAgentInstructionsState(stateRoot).sha256 !== expected) return null;
    createRegularFileExclusive(target, bytes);
    return stateFromBytes(parseAgentInstructionsConfig(bytes), bytes);
  }

  const result = replaceRegularFileExpectedHash(target, expected, bytes);
  if (result.tag === "STALE") return null;
  return stateFromBytes(parseAgentInstructionsConfig(bytes), bytes);
};
