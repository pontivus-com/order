import {
  closeSync,
  constants,
  fstatSync,
  lstatSync,
  openSync,
  readFileSync,
} from "node:fs";
import { join } from "node:path";

import {
  assignmentKey,
  parseAgentInstructionsConfig,
  serializeAgentInstructionsConfig,
} from "../core/agent-instructions.ts";
import {
  AgentInstructionsConfigSchema,
  AgentInstructionsStateSchema,
  OpenCodeModelRefSchema,
  Sha256Schema,
  type AgentInstructionsConfig,
  type AgentInstructionsState,
  type Sha256,
} from "../core/contracts.ts";
import {
  createRegularFileExclusive,
  replaceRegularFileExpectedHash,
} from "./file-write.ts";
import { ensureSupportedStateRoot, sha256 } from "./runtime.ts";

const agentInstructionsPath = (stateRoot: string): string =>
  join(stateRoot, "agent-instructions.json");

const shippedAgentInstructionsBytes = (): Uint8Array =>
  new Uint8Array(readFileSync(
    new URL("../../resources/agent-instructions.json", import.meta.url),
  ));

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
    throw new TypeError("agent-instructions.json must be a regular non-symlink file: " + target);
  }
  const descriptor = openSync(target, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    validateAgentInstructionsDescriptor(descriptor);
    const opened = fstatSync(descriptor, { bigint: true });
    if (entry.dev !== opened.dev || entry.ino !== opened.ino || entry.mode !== opened.mode) {
      throw new TypeError("agent-instructions.json changed during inspection: " + target);
    }
    return new Uint8Array(readFileSync(descriptor));
  } finally {
    closeSync(descriptor);
  }
};

const stateFromBytes = (
  configuration: AgentInstructionsConfig,
  bytes: Uint8Array,
): AgentInstructionsState => AgentInstructionsStateSchema.parse({
  configuration,
  sha256: sha256(bytes),
});

/** Skill/prompt IDs and assignment keys are fixed v1 identities; only text and references are editable. */
const assertFixedInstructionInventory = (
  candidate: AgentInstructionsConfig,
  shipped: AgentInstructionsConfig,
): void => {
  const ids = (values: readonly { id: string }[]): string =>
    [...values].map((value) => value.id).sort().join("\n");
  const keys = (values: AgentInstructionsConfig["assignments"]): string =>
    [...values].map(assignmentKey).sort().join("\n");
  if (
    ids(candidate.skills) !== ids(shipped.skills) ||
    ids(candidate.prompts) !== ids(shipped.prompts) ||
    keys(candidate.assignments) !== keys(shipped.assignments)
  ) {
    throw new TypeError("agent-instructions skill/prompt identities and assignment keys are fixed");
  }
};

/**
 * D06.1: an optional `modelSelection.assignmentModels` entry is effective only
 * when its exact key tuple names an existing D05.7 assignment, and each key may
 * appear at most once. The strict schema owns shape/unknown-field validation;
 * this owner additionally proves reference integrity on every load and save.
 * Absence is plain inheritance and never rewrites the shipped D05.7 bytes.
 */
const assertModelSelectionIntegrity = (
  configuration: AgentInstructionsConfig,
): void => {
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
    assertFixedInstructionInventory(configuration, shipped);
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
  assertFixedInstructionInventory(
    configuration,
    parseAgentInstructionsConfig(shippedAgentInstructionsBytes()),
  );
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
