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
  parseAgentInstructionsConfig,
  serializeAgentInstructionsConfig,
} from "../core/agent-instructions.ts";
import {
  AgentInstructionsConfigSchema,
  AgentInstructionsStateSchema,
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

export const readAgentInstructionsState = (stateRoot: string): AgentInstructionsState => {
  const saved = readSavedAgentInstructionsBytes(stateRoot);
  if (saved !== null) {
    return stateFromBytes(parseAgentInstructionsConfig(saved), saved);
  }
  const configuration = parseAgentInstructionsConfig(shippedAgentInstructionsBytes());
  // A fresh install has no stored bytes; its identity is the canonical serialization.
  return stateFromBytes(
    configuration,
    new TextEncoder().encode(serializeAgentInstructionsConfig(configuration)),
  );
};

export const writeAgentInstructionsExpected = (
  stateRoot: string,
  expectedSha256: Sha256,
  configuration: AgentInstructionsConfig,
): AgentInstructionsState | null => {
  ensureSupportedStateRoot(stateRoot);
  const expected = Sha256Schema.parse(expectedSha256);
  const canonical = AgentInstructionsConfigSchema.parse(configuration);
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
