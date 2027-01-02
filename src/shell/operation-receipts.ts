import { lstatSync, mkdirSync, readdirSync, readFileSync, unlinkSync } from "node:fs";
import { join, resolve } from "node:path";
import { canonicalJson } from "../core/canonical.ts";
import { EffectKeySchema, type EffectKey } from "../core/contracts.ts";
import { createRegularFileExclusive, fsyncParent, isAnonymousWriteTemporaryName } from "./file-write.ts";
import { validProcessGroupId } from "./process.ts";

// §40.2: retain the original receipt encoding, but never expose a saved
// numeric process group as signal authority for a later daemon invocation.
const operationCustodyDirectory = (stateRoot: string): string => {
  const directory = join(resolve(stateRoot), "operation-custody");
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  const stat = lstatSync(directory, { throwIfNoEntry: false });
  if (stat === undefined || !stat.isDirectory() || stat.isSymbolicLink()) {
    throw new TypeError("operation custody directory must be a real directory");
  }
  return directory;
};

export const writeOperationCustodyReceipt = (stateRoot: string, effectKey: string, processGroupId: number): void => {
  const key = EffectKeySchema.parse(effectKey);
  if (!validProcessGroupId(processGroupId)) throw new TypeError("invalid operation custody process-group id");
  const target = join(operationCustodyDirectory(stateRoot), key);
  // createRegularFileExclusive links a fully fsynced owner-only regular file
  // atomically and refuses an existing receipt for the same key.
  createRegularFileExclusive(
    target,
    new TextEncoder().encode(canonicalJson({ effectKey: key, processGroupId })),
    0o600,
  );
};

export const clearOperationCustodyReceipt = (stateRoot: string, effectKey: string): void => {
  const target = join(operationCustodyDirectory(stateRoot), EffectKeySchema.parse(effectKey));
  const stat = lstatSync(target, { throwIfNoEntry: false });
  if (stat === undefined) return;
  if (!stat.isFile() || stat.isSymbolicLink()) {
    throw new TypeError("operation custody receipt is not a regular file");
  }
  unlinkSync(target);
  fsyncParent(target);
};

export const readOperationCustodyKeys = (stateRoot: string): readonly EffectKey[] => {
  const directory = operationCustodyDirectory(stateRoot);
  const keys: EffectKey[] = [];
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const absolute = join(directory, entry.name);
    const stat = lstatSync(absolute);
    if (!stat.isFile() || stat.isSymbolicLink()) {
      throw new TypeError("unsafe operation custody entry");
    }
    // Cold custody excludes concurrent writers. A crash on either side of
    // linkSync can leave a temporary name. Keep any linked receipt intact.
    if (isAnonymousWriteTemporaryName(entry.name)) {
      unlinkSync(absolute);
      fsyncParent(absolute);
      continue;
    }
    const effectKey = EffectKeySchema.parse(entry.name);
    const parsed: unknown = JSON.parse(
      new TextDecoder("utf-8", { fatal: true }).decode(new Uint8Array(readFileSync(absolute))),
    );
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
      throw new TypeError("malformed operation custody receipt");
    }
    const record = parsed as Record<string, unknown>;
    if (record.effectKey !== effectKey || !validProcessGroupId(record.processGroupId)) {
      throw new TypeError("malformed operation custody receipt");
    }
    keys.push(effectKey);
  }
  return keys.sort();
};
