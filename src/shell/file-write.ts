import {
  closeSync,
  constants,
  fchmodSync,
  fstatSync,
  fsyncSync,
  linkSync,
  lstatSync,
  openSync,
  readFileSync,
  renameSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";

import {
  type ExpectedHashWriteResult,
  ExpectedHashWriteResultSchema,
  type RunEventId,
  RunEventIdSchema,
  type Sha256,
  Sha256Schema,
} from "../core/contracts.ts";
import { byteEqual, sha256 } from "./runtime.ts";

const enoent = (error: unknown): boolean =>
  typeof error === "object" && error !== null && "code" in error && (error as { code?: unknown }).code === "ENOENT";

const removeIfPresent = (path: string): void => {
  try {
    if (lstatSync(path).isFile()) unlinkSync(path);
  } catch (error) {
    if (!enoent(error)) throw error;
  }
};

export const fsyncParent = (target: string): void => {
  const descriptor = openSync(dirname(target), constants.O_RDONLY | constants.O_DIRECTORY);
  try {
    fsyncSync(descriptor);
  } finally {
    closeSync(descriptor);
  }
};

const uncertainFilePublication = (error: unknown): Error =>
  Object.assign(new Error("File publication readback or synchronization failed", { cause: error }), {
    orderCode: "FILE_PUBLICATION_UNCERTAIN" as const,
  });

const afterPublicationEffect = <T>(effect: () => T): T => {
  try {
    return effect();
  } catch (error) {
    throw uncertainFilePublication(error);
  }
};

export const isFilePublicationUncertain = (error: unknown): boolean =>
  typeof error === "object" &&
  error !== null &&
  "orderCode" in error &&
  error.orderCode === "FILE_PUBLICATION_UNCERTAIN";

const verifyParentDirectory = (target: string): void => {
  const stat = lstatSync(dirname(target));
  if (stat.isSymbolicLink() || !stat.isDirectory()) {
    throw new TypeError("write target parent must be a regular directory");
  }
};

const verifyRegularTarget = (target: string): Readonly<{ bytes: Uint8Array; mode: number }> => {
  const stat = lstatSync(target);
  if (stat.isSymbolicLink() || !stat.isFile()) {
    throw new TypeError("write target must be an existing regular non-symlink file");
  }
  return { bytes: new Uint8Array(readFileSync(target)), mode: stat.mode & 0o777 };
};

// Only anonymous writes use a PID and a random v4 UUID. Intent staging
// names carry durable ownership and must never match this predicate.
export const isAnonymousWriteTemporaryName = (name: string): boolean =>
  /^\.order-write-[1-9][0-9]*-[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.tmp$/.test(name);

const writeTemporary = (target: string, bytes: Uint8Array, mode: number, intentTemporary?: string): string => {
  const temporary = intentTemporary ?? join(dirname(target), `.order-write-${process.pid}-${crypto.randomUUID()}.tmp`);
  const descriptor = openSync(
    temporary,
    constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW,
    intentTemporary === undefined ? mode : 0o600,
  );
  try {
    fchmodSync(descriptor, intentTemporary === undefined ? mode : 0o600);
    writeFileSync(descriptor, bytes);
    fsyncSync(descriptor);
    if (intentTemporary !== undefined) {
      fchmodSync(descriptor, mode);
      fsyncSync(descriptor);
      const held = fstatSync(descriptor);
      const named = lstatSync(temporary);
      if (
        !named.isFile() ||
        named.isSymbolicLink() ||
        named.dev !== held.dev ||
        named.ino !== held.ino ||
        named.nlink !== 1 ||
        held.nlink !== 1 ||
        (named.mode & 0o777) !== mode
      ) {
        throw new TypeError("proposal intent staging identity changed during write");
      }
    }
  } catch (error) {
    if (intentTemporary === undefined) {
      try {
        removeIfPresent(temporary);
      } catch {
        /* preserve the original failure */
      }
    }
    throw error;
  } finally {
    closeSync(descriptor);
  }
  return temporary;
};

const replaceFromTemporary = (target: string, temporary: string, expectedSha256: Sha256): Sha256 => {
  try {
    renameSync(temporary, target);
  } catch (error) {
    removeIfPresent(temporary);
    throw error;
  }
  try {
    fsyncParent(target);
    const afterHash = sha256(verifyRegularTarget(target).bytes);
    if (afterHash !== expectedSha256) throw new TypeError("guarded file write read-back hash mismatch");
    return afterHash;
  } catch (error) {
    throw uncertainFilePublication(error);
  }
};

export const createRegularFileExclusive = (target: string, bytes: Uint8Array, mode = 0o600): Sha256 => {
  verifyParentDirectory(target);
  const temporary = writeTemporary(target, bytes, mode);
  try {
    // The final path is absent until the complete fsynced inode is linked.
    linkSync(temporary, target);
  } catch (error) {
    removeIfPresent(temporary);
    throw error;
  }
  try {
    fsyncParent(target);
    unlinkSync(temporary);
    fsyncParent(target);
    const expected = sha256(bytes);
    const observed = verifyRegularTarget(target);
    const actual = sha256(observed.bytes);
    if (actual !== expected || observed.mode !== (mode & 0o777)) {
      throw new TypeError("exclusive file create read-back hash or mode mismatch");
    }
    return actual;
  } catch (error) {
    throw uncertainFilePublication(error);
  }
};

export const replaceRegularFileExpectedHash = (
  target: string,
  expectedSha256: Sha256,
  bytes: Uint8Array,
  requestId?: RunEventId,
): ExpectedHashWriteResult => {
  const expected = Sha256Schema.parse(expectedSha256);
  verifyParentDirectory(target);
  const current = verifyRegularTarget(target);
  const currentHash = sha256(current.bytes);
  if (currentHash !== expected) {
    return ExpectedHashWriteResultSchema.parse({
      tag: "STALE",
      currentSha256: currentHash,
    });
  }

  const nextHash = sha256(bytes);
  if (nextHash === currentHash) return ExpectedHashWriteResultSchema.parse({ tag: "UPDATED", sha256: nextHash });
  if (requestId !== undefined) requireProposalTemporaryAbsent(target, requestId);
  const temporary = writeTemporary(
    target,
    bytes,
    current.mode,
    requestId === undefined ? undefined : proposalTemporary(target, requestId),
  );
  try {
    // Recheck after staging and immediately before the atomic replacement.
    // A concurrent same-process Order write therefore returns STALE without
    // publishing its already-prepared temporary bytes.
    const beforeRename = verifyRegularTarget(target);
    const beforeRenameHash = sha256(beforeRename.bytes);
    if (beforeRenameHash !== expected || beforeRename.mode !== current.mode) {
      removeIfPresent(temporary);
      return ExpectedHashWriteResultSchema.parse({
        tag: "STALE",
        currentSha256: beforeRenameHash,
      });
    }
    const written = replaceFromTemporary(target, temporary, nextHash);
    return ExpectedHashWriteResultSchema.parse({ tag: "UPDATED", sha256: written });
  } catch (error) {
    removeIfPresent(temporary);
    throw error;
  }
};

// The durable intent owns exactly one reserved sibling. Ordinary guarded
// writes retain their existing ephemeral staging and permission semantics.
const proposalTemporary = (target: string, intentId: RunEventId): string =>
  join(dirname(target), `.order-write-${RunEventIdSchema.parse(intentId)}.tmp`);

export const requireProposalTemporaryAbsent = (target: string, intentId: RunEventId): void => {
  verifyParentDirectory(target);
  if (lstatSync(proposalTemporary(target, intentId), { throwIfNoEntry: false }) !== undefined) {
    throw new TypeError("proposal intent staging path already exists");
  }
};

const gitMode = (mode: number): "100644" | "100755" => ((mode & 0o111) === 0 ? "100644" : "100755");
export const proposalBaseModeMatches = (base: Sha256 | null, mode: "100644" | "100755" | null): boolean =>
  (base === null) === (mode === null);

// The same physical target proof is used by the guarded writer and by
// read-only pending-publication inspection. Unknown I/O failures propagate.
const proposalStagingConflict = (message: string): TypeError =>
  Object.assign(new TypeError(message), { proposalStagingConflict: true as const });

export const observeProposalTargetPublication = (
  target: string,
  baseSha256: Sha256 | null,
  baseGitMode: "100644" | "100755" | null | undefined,
  postimageSha256: Sha256,
  postimage: Uint8Array,
  intentId?: RunEventId,
): Readonly<{ tag: "ABSENT" | "BASE" | "POSTIMAGE" | "CONFLICT"; mode: number }> => {
  verifyParentDirectory(target);
  const before = lstatSync(target, { throwIfNoEntry: false });
  const mode = before === undefined ? 0o644 : before.mode & 0o777;
  const expectedMode = baseGitMode === null ? "100644" : baseGitMode;
  if (before !== undefined && (before.isSymbolicLink() || !before.isFile())) return { tag: "CONFLICT", mode };
  let tag: "ABSENT" | "BASE" | "POSTIMAGE" | "CONFLICT" =
    before === undefined && baseSha256 === null ? "ABSENT" : "CONFLICT";
  if (before !== undefined) {
    const descriptor = openSync(target, constants.O_RDONLY | constants.O_NOFOLLOW);
    try {
      const initial = fstatSync(descriptor);
      if (
        !initial.isFile() ||
        initial.dev !== before.dev ||
        initial.ino !== before.ino ||
        initial.uid !== before.uid ||
        initial.mode !== before.mode ||
        initial.nlink !== before.nlink
      )
        throw new TypeError("proposal target identity changed during observation");
      const observed = new Uint8Array(readFileSync(descriptor));
      const after = lstatSync(target);
      const held = fstatSync(descriptor);
      if (
        after.dev !== before.dev ||
        after.ino !== before.ino ||
        after.uid !== before.uid ||
        after.mode !== before.mode ||
        after.nlink !== before.nlink ||
        after.size !== before.size ||
        after.mtimeMs !== before.mtimeMs ||
        after.ctimeMs !== before.ctimeMs ||
        held.size !== initial.size ||
        held.mtimeMs !== initial.mtimeMs ||
        held.ctimeMs !== initial.ctimeMs
      )
        throw new TypeError("proposal target changed during observation");
      const digest = sha256(observed);
      tag =
        expectedMode !== undefined && gitMode(mode) !== expectedMode
          ? "CONFLICT"
          : digest === postimageSha256 && byteEqual(observed, postimage)
            ? "POSTIMAGE"
            : baseSha256 !== null && digest === baseSha256
              ? "BASE"
              : "CONFLICT";
    } finally {
      closeSync(descriptor);
    }
  }
  if (intentId !== undefined && tag !== "CONFLICT") {
    try {
      inspectProposalTemporary(
        target,
        proposalTemporary(target, intentId),
        postimage,
        mode,
        tag === "POSTIMAGE",
        false,
      );
    } catch (error) {
      if (error instanceof TypeError && "proposalStagingConflict" in error && error.proposalStagingConflict === true)
        return { tag: "CONFLICT", mode };
      throw error;
    }
  }
  return { tag, mode };
};

const inspectProposalTemporary = (
  target: string,
  temporary: string,
  bytes: Uint8Array,
  mode: number,
  published: boolean,
  remove: boolean,
  requireComplete = false,
): "ABSENT" | "PREFIX" | "COMPLETE" | "PUBLISHED" => {
  const initial = lstatSync(temporary, { throwIfNoEntry: false });
  if (initial === undefined) {
    if (!remove && requireComplete) {
      throw proposalStagingConflict("proposal intent staging disappeared");
    }
    return "ABSENT";
  }
  const uid = process.getuid?.();
  if (
    uid === undefined ||
    !initial.isFile() ||
    initial.isSymbolicLink() ||
    initial.uid !== uid ||
    ![0o600, mode].includes(initial.mode & 0o777)
  ) {
    throw proposalStagingConflict(
      `proposal intent staging custody is unproved: ${JSON.stringify({ uid, initialUid: initial.uid, isFile: initial.isFile(), isSymlink: initial.isSymbolicLink(), initialMode: initial.mode & 0o777, expectedMode: mode })}`,
    );
  }
  const descriptor = openSync(temporary, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    const before = fstatSync(descriptor);
    if (
      before.dev !== initial.dev ||
      before.ino !== initial.ino ||
      before.uid !== uid ||
      before.mode !== initial.mode ||
      before.nlink !== initial.nlink ||
      before.size !== initial.size ||
      before.mtimeMs !== initial.mtimeMs ||
      before.ctimeMs !== initial.ctimeMs
    ) {
      throw new TypeError("proposal intent staging identity changed");
    }
    const observed = new Uint8Array(readFileSync(descriptor));
    const after = lstatSync(temporary);
    const held = fstatSync(descriptor);
    if (
      after.dev !== before.dev ||
      after.ino !== before.ino ||
      after.mode !== before.mode ||
      after.uid !== uid ||
      after.nlink !== before.nlink ||
      after.size !== before.size ||
      held.size !== before.size ||
      held.mtimeMs !== before.mtimeMs ||
      held.ctimeMs !== before.ctimeMs
    ) {
      throw new TypeError("proposal intent staging changed during observation");
    }
    if (observed.length > bytes.length || !byteEqual(observed, bytes.subarray(0, observed.length))) {
      throw proposalStagingConflict("proposal intent staging bytes are not an admitted prefix");
    }
    const complete = before.nlink === 1 && (before.mode & 0o777) === mode && byteEqual(observed, bytes);
    if (requireComplete && !complete) {
      throw proposalStagingConflict("proposal intent staging is not the complete admitted postimage");
    }
    if (before.nlink !== 1) {
      const actual = lstatSync(target, { throwIfNoEntry: false });
      if (
        !published ||
        before.nlink !== 2 ||
        actual === undefined ||
        actual.dev !== before.dev ||
        actual.ino !== before.ino ||
        (before.mode & 0o777) !== mode ||
        !byteEqual(observed, bytes)
      ) {
        throw proposalStagingConflict("proposal intent staging link custody is unproved");
      }
    }
    // A recovered complete staging file may predate the original writer's
    // last synchronization. Establish its durability before publication.
    if (requireComplete) fsyncSync(descriptor);
    if (remove || requireComplete) {
      const current = lstatSync(temporary);
      if (current.dev !== before.dev || current.ino !== before.ino || current.ctimeMs !== before.ctimeMs)
        throw new TypeError("proposal intent staging changed before settlement");
    }
    if (remove) {
      unlinkSync(temporary);
      afterPublicationEffect(() => fsyncParent(target));
    }
    if (before.nlink !== 1) return "PUBLISHED";
    return complete ? "COMPLETE" : "PREFIX";
  } finally {
    closeSync(descriptor);
  }
};

// Publish or settle only the exact postimage and Git mode admitted by the
// durable intent. Unknown staging is never removed. Re-observation of an
// admitted postimage does not repeat the publication effect.
/** Recover only observed bytes; never republish a Save from its hashes. */
export const settleStageSaveReadback = (
  target: string,
  requestId: RunEventId,
  base: Sha256,
  postimage: Sha256,
): "BASE" | "POSTIMAGE" => {
  verifyParentDirectory(target);
  const current = verifyRegularTarget(target);
  const observed = sha256(current.bytes);
  if (observed !== base && observed !== postimage) throw new TypeError("unproved stage Save target bytes");
  const temporary = proposalTemporary(target, requestId);
  if (lstatSync(temporary, { throwIfNoEntry: false }) !== undefined) {
    const staged = verifyRegularTarget(temporary);
    if (sha256(staged.bytes) !== postimage) throw new TypeError("unproved stage Save staging bytes");
    inspectProposalTemporary(target, temporary, staged.bytes, current.mode, observed === postimage, true, false);
  }
  requireProposalTemporaryAbsent(target, requestId);
  const descriptor = openSync(target, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    const held = fstatSync(descriptor);
    const named = lstatSync(target);
    if (
      !held.isFile() ||
      held.dev !== named.dev ||
      held.ino !== named.ino ||
      sha256(new Uint8Array(readFileSync(descriptor))) !== observed
    )
      throw new TypeError("stage Save readback changed");
    fsyncSync(descriptor);
    fsyncParent(target);
    if (sha256(verifyRegularTarget(target).bytes) !== observed)
      throw new TypeError("stage Save readback changed after synchronization");
  } finally {
    closeSync(descriptor);
  }
  return observed === base ? "BASE" : "POSTIMAGE";
};

export const settleProposalFilePublication = (
  target: string,
  intentId: RunEventId,
  baseSha256: Sha256 | null,
  baseGitMode: "100644" | "100755" | null,
  postimageSha256: Sha256,
  bytes: Uint8Array,
  dispositionOnly: boolean,
): Sha256 => {
  verifyParentDirectory(target);
  if (!proposalBaseModeMatches(baseSha256, baseGitMode) || sha256(bytes) !== Sha256Schema.parse(postimageSha256)) {
    throw new TypeError("proposal publication does not match durable intent");
  }
  const expectedMode = baseGitMode ?? "100644";
  const temporary = proposalTemporary(target, intentId);
  const observe = () => {
    const state = observeProposalTargetPublication(target, baseSha256, expectedMode, postimageSha256, bytes);
    if (state.tag === "CONFLICT" || (state.tag === "ABSENT" && baseSha256 !== null))
      throw new TypeError("proposal target differs from durable intent base, postimage or mode");
    return { published: state.tag === "POSTIMAGE", mode: state.mode };
  };
  const current = observe();
  if (current.published !== dispositionOnly) {
    throw new TypeError("proposal target changed between exact proof and settlement");
  }
  if (current.published) {
    inspectProposalTemporary(target, temporary, bytes, current.mode, true, true);
  } else {
    const staged = inspectProposalTemporary(target, temporary, bytes, current.mode, false, false);
    if (staged === "PREFIX") {
      inspectProposalTemporary(target, temporary, bytes, current.mode, false, true);
    }
    if (staged !== "COMPLETE") {
      writeTemporary(target, bytes, current.mode, temporary);
    }
    const checked = observe();
    if (checked.published || checked.mode !== current.mode) {
      throw new TypeError("proposal target changed before publication");
    }
    // The staged inode is now the sole publication input. Re-verify its
    // identity, complete bytes and mode immediately before the effect.
    inspectProposalTemporary(target, temporary, bytes, current.mode, false, false, true);
    if (baseSha256 === null) linkSync(temporary, target);
    else renameSync(temporary, target);
    afterPublicationEffect(() => {
      fsyncParent(target);
      inspectProposalTemporary(target, temporary, bytes, current.mode, true, true);
    });
  }
  afterPublicationEffect(() => {
    fsyncParent(target);
    if (!observe().published) {
      throw new TypeError("proposal publication read-back is not the admitted postimage");
    }
  });
  return postimageSha256;
};

export type ExpectedHashRemovalResult = Readonly<{ tag: "REMOVED" } | { tag: "STALE"; currentSha256: Sha256 }>;

export const removeRegularFileExpectedHash = (target: string, expectedSha256: Sha256): ExpectedHashRemovalResult => {
  verifyParentDirectory(target);
  const expected = Sha256Schema.parse(expectedSha256);
  const current = verifyRegularTarget(target);
  const currentHash = sha256(current.bytes);
  if (currentHash !== expected) return { tag: "STALE", currentSha256: currentHash };

  unlinkSync(target);
  try {
    fsyncParent(target);
    if (lstatSync(target, { throwIfNoEntry: false }) !== undefined) {
      throw new TypeError("guarded file removal read-back found a target");
    }
    return { tag: "REMOVED" };
  } catch (error) {
    throw uncertainFilePublication(error);
  }
};
