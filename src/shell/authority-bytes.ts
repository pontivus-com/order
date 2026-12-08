import { closeSync, constants, fstatSync, lstatSync, mkdirSync, openSync, readFileSync, realpathSync } from "node:fs";
import { join, resolve } from "node:path";
import { type ArtifactRef, ArtifactRefSchema } from "../core/contracts.ts";
import { canonicalAbsolutePathIsWithinRoot } from "../core/governance.ts";
import { createRegularFileExclusive } from "./file-write.ts";
import { readCommittedFile, readWorkingTreeFile } from "./repository.ts";
import { sha256 } from "./runtime.ts";

const exactDirectory = (path: string): void => {
  if (!lstatSync(path).isDirectory() || realpathSync(path) !== path)
    throw new TypeError(`Order authority custody requires exact non-symlink directory: ${path}`);
};

const authorityBlobPath = (stateRoot: string, artifact: ArtifactRef, create: boolean): string => {
  exactDirectory(stateRoot);
  for (const path of [join(stateRoot, "authority"), join(stateRoot, "authority", "sha256")]) {
    if (create && lstatSync(path, { throwIfNoEntry: false }) === undefined) {
      try {
        mkdirSync(path, { mode: 0o700 });
      } catch (error) {
        if (lstatSync(path, { throwIfNoEntry: false }) === undefined) throw error;
      }
    }
    exactDirectory(path);
  }
  return join(stateRoot, "authority", "sha256", artifact.sha256.slice("sha256:".length));
};

export const verifyOrderAuthorityBytes = (artifact: ArtifactRef, bytes: Uint8Array): void => {
  const source = ArtifactRefSchema.parse(artifact).orderSource;
  if (source === undefined || sha256(bytes) !== artifact.sha256)
    throw new TypeError("Order authority source hash or identity does not match");
  const decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
  decoder.decode(bytes);
  for (const [start, end] of source.ranges) {
    if (end > bytes.length) throw new TypeError("Order authority range exceeds exact source bytes");
    decoder.decode(bytes.subarray(start, end));
  }
};

export const readRetainedOrderAuthority = (stateRoot: string, artifact: ArtifactRef): Uint8Array => {
  const value = ArtifactRefSchema.parse(artifact);
  if (value.orderSource === undefined) throw new TypeError("not an Order authority ArtifactRef");
  const path = authorityBlobPath(stateRoot, value, false);
  const descriptor = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const before = fstatSync(descriptor, { bigint: true });
    if (!before.isFile()) throw new TypeError("Order authority custody is not a regular file");
    const bytes = new Uint8Array(readFileSync(descriptor));
    const after = fstatSync(descriptor, { bigint: true });
    const entry = lstatSync(path, { bigint: true });
    if (
      !entry.isFile() ||
      before.dev !== entry.dev ||
      before.ino !== entry.ino ||
      before.size !== after.size ||
      before.mtimeNs !== after.mtimeNs ||
      before.ctimeNs !== after.ctimeNs
    )
      throw new TypeError("Order authority custody changed during read");
    verifyOrderAuthorityBytes(value, bytes);
    return bytes;
  } finally {
    closeSync(descriptor);
  }
};

export const retainOrderAuthority = (
  stateRoot: string,
  projectRoots: readonly string[],
  artifact: ArtifactRef,
  bytes: Uint8Array,
): void => {
  verifyOrderAuthorityBytes(artifact, bytes);
  exactDirectory(stateRoot);
  for (const root of projectRoots) {
    if (resolve(root) !== root) throw new TypeError("configured repository root is not canonical");
    const physical = lstatSync(root, { throwIfNoEntry: false }) === undefined ? root : realpathSync(root);
    if (
      canonicalAbsolutePathIsWithinRoot(stateRoot, root) ||
      canonicalAbsolutePathIsWithinRoot(root, stateRoot) ||
      canonicalAbsolutePathIsWithinRoot(stateRoot, physical) ||
      canonicalAbsolutePathIsWithinRoot(physical, stateRoot)
    )
      throw new TypeError("Order authority state and target roots must be disjoint");
  }
  const path = authorityBlobPath(stateRoot, artifact, true);
  if (lstatSync(path, { throwIfNoEntry: false }) === undefined) {
    try {
      createRegularFileExclusive(path, bytes);
    } catch (error) {
      if (lstatSync(path, { throwIfNoEntry: false }) === undefined) throw error;
    }
  }
  readRetainedOrderAuthority(stateRoot, artifact);
};

export const readArtifactBytes = async (
  stateRoot: string | undefined,
  repositoryRoot: string,
  artifact: ArtifactRef,
): Promise<Uint8Array> => {
  if (artifact.orderSource !== undefined) {
    if (stateRoot === undefined) throw new TypeError("Order authority requires explicit state-root custody");
    return readRetainedOrderAuthority(stateRoot, artifact);
  }
  const bytes =
    artifact.gitCommit === null
      ? readWorkingTreeFile(repositoryRoot, artifact.repositoryPath)
      : await readCommittedFile(repositoryRoot, artifact.gitCommit, artifact.repositoryPath);
  if (sha256(bytes) !== artifact.sha256)
    throw new TypeError(`ArtifactRef bytes no longer match: ${artifact.repositoryPath}`);
  return bytes;
};
