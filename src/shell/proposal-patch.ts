import { chmodSync, lstatSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  type RepositoryPath,
  RepositoryPathSchema,
  type RunEvent,
  type RunEventId,
  type Sha256,
  Sha256Schema,
} from "../core/contracts.ts";
// Historical-only decode: consumed exclusively by the retained Git-scratch
// proof for unifiedDiff events. No current content-bearing proposal path uses it.
import { interpretMarkdownProposal } from "../core/markdown-proposal.ts";
import {
  proposalBaseModeMatches,
  requireProposalTemporaryAbsent,
  settleProposalFilePublication,
} from "./file-write.ts";
import { createWorkingTreeFileExclusive, ensureInsideRoot, readWorkingTreeFile, runGit, utf8 } from "./repository.ts";
import { byteEqual, sha256 } from "./runtime.ts";

export const readProposalBase = (
  repositoryRoot: string,
  path: RepositoryPath,
  baseSha256: Sha256 | null,
): Uint8Array | null => {
  const target = ensureInsideRoot(repositoryRoot, path, baseSha256 === null);
  if (baseSha256 === null) {
    if (lstatSync(target, { throwIfNoEntry: false }) !== undefined)
      throw Object.assign(new TypeError("new proposal target already exists"), { proposalCurrentDrift: true as const });
    return null;
  }
  const bytes = new Uint8Array(readFileSync(target));
  if (sha256(bytes) !== Sha256Schema.parse(baseSha256))
    throw Object.assign(new TypeError("artifact proposal baseSha256 is stale"), {
      proposalCurrentDrift: true as const,
    });
  return bytes;
};
export const patchPaths = async (repositoryRoot: string, patch: Uint8Array): Promise<readonly RepositoryPath[]> => {
  const output = await runGit(repositoryRoot, ["apply", "--numstat", "-z", "-"], patch);
  const records = utf8.decode(output).split("\0");
  const paths: RepositoryPath[] = [];

  for (let index = 0; index < records.length; index += 1) {
    const record = records[index]!;
    if (record.length === 0) continue;
    const firstTab = record.indexOf("\t");
    const secondTab = firstTab < 0 ? -1 : record.indexOf("\t", firstTab + 1);
    if (firstTab < 0 || secondTab < 0) throw new TypeError("invalid git apply --numstat output");
    const path = record.slice(secondTab + 1);
    if (path.length === 0) {
      throw new TypeError("proposal patches may not rename or copy files");
    }
    paths.push(RepositoryPathSchema.parse(path));
  }

  return [...new Set(paths)].sort();
};
const requireProposalPatchTarget = async (
  repositoryRoot: string,
  patch: Uint8Array,
  canonicalTarget: RepositoryPath,
): Promise<void> => {
  const changedPaths = await patchPaths(repositoryRoot, patch);
  if (changedPaths.length !== 1 || changedPaths[0] !== canonicalTarget) {
    throw new TypeError("proposal patch must modify exactly its canonical targetPath");
  }
};
export type ProposalPatchVerification = Readonly<{
  baseGitMode: "100644" | "100755" | null;
  postimage: Uint8Array;
  postimageSha256: Sha256;
}>;
const previewProposalPatch = async (
  repositoryRoot: string,
  canonicalTarget: RepositoryPath,
  target: string,
  baseSha256: Sha256 | null,
  patch: Uint8Array,
  unifiedDiff: string,
): Promise<ProposalPatchVerification> => {
  const scratch = mkdtempSync(join(tmpdir(), "order-proposal-preview-"));
  try {
    const bytes = readProposalBase(repositoryRoot, canonicalTarget, baseSha256);
    const executable = bytes !== null && (lstatSync(target).mode & 0o111) !== 0;
    const baseGitMode = bytes === null ? null : executable ? "100755" : "100644";
    const interpreted = interpretMarkdownProposal(canonicalTarget, baseSha256, bytes, unifiedDiff);
    if (interpreted.kind === "failure") throw new TypeError(interpreted.reason);
    if (bytes !== null) {
      createWorkingTreeFileExclusive(scratch, canonicalTarget, bytes);
      chmodSync(join(scratch, canonicalTarget), lstatSync(target).mode & 0o777);
    }
    await runGit(scratch, ["apply", "--check", "--binary", "-"], patch);
    await runGit(scratch, ["apply", "--binary", "-"], patch);
    const postimage = lstatSync(join(scratch, canonicalTarget), { throwIfNoEntry: false });
    if (!postimage?.isFile() || ((postimage.mode & 0o111) !== 0) !== executable) {
      throw new TypeError("proposal must produce a regular target file with the admitted Git mode");
    }
    const actual = readWorkingTreeFile(scratch, canonicalTarget);
    if (!byteEqual(actual, interpreted.postimage))
      throw new TypeError("Git postimage differs from exact proposal interpretation");
    const postimageSha256 = sha256(actual);
    if (baseSha256 !== null && postimageSha256 === Sha256Schema.parse(baseSha256)) {
      throw new TypeError("proposal postimage must differ from its existing base");
    }
    return { baseGitMode, postimage: actual, postimageSha256 };
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
};
export const verifyProposalPatchAdoption = async (
  repositoryRoot: string,
  targetPath: RepositoryPath,
  baseSha256: Sha256 | null,
  unifiedDiff: string,
): Promise<ProposalPatchVerification> => {
  const canonicalTarget = RepositoryPathSchema.parse(targetPath);
  const target = ensureInsideRoot(repositoryRoot, canonicalTarget, baseSha256 === null);
  readProposalBase(repositoryRoot, canonicalTarget, baseSha256);

  const patch = new TextEncoder().encode(unifiedDiff);
  await requireProposalPatchTarget(repositoryRoot, patch, canonicalTarget);
  const verification = await previewProposalPatch(
    repositoryRoot,
    canonicalTarget,
    target,
    baseSha256,
    patch,
    unifiedDiff,
  );
  await runGit(repositoryRoot, ["apply", "--check", "--binary", "-"], patch);
  return verification;
};
// The postimage of a current proposal is the exact UTF-8 encoding of its
// content text. A fatal round-trip rejects lone surrogates so the admitted
// bytes are byte-for-byte reproducible from the immutable event.
const exactContentBytes = (content: string): Uint8Array => {
  const bytes = new TextEncoder().encode(content);
  if (new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes) !== content)
    throw new TypeError("proposal content must be exact UTF-8 text");
  return bytes;
};
export const verifyProposalContentAdoption = (
  repositoryRoot: string,
  targetPath: RepositoryPath,
  baseSha256: Sha256 | null,
  content: string,
): ProposalPatchVerification => {
  const canonicalTarget = RepositoryPathSchema.parse(targetPath);
  const target = ensureInsideRoot(repositoryRoot, canonicalTarget, baseSha256 === null);
  const base = readProposalBase(repositoryRoot, canonicalTarget, baseSha256);
  const stat = base === null ? undefined : lstatSync(target, { throwIfNoEntry: false });
  if (base !== null && (stat === undefined || !stat.isFile()))
    throw new TypeError("proposal target must be an existing regular file");
  const postimage = exactContentBytes(content);
  const postimageSha256 = sha256(postimage);
  if (baseSha256 !== null && postimageSha256 === Sha256Schema.parse(baseSha256))
    throw new TypeError("proposal postimage must differ from its existing base");
  const baseGitMode = stat === undefined ? null : (stat.mode & 0o111) !== 0 ? "100755" : "100644";
  return { baseGitMode, postimage, postimageSha256 };
};
export const requireProposalIntentStagingAbsent = (
  repositoryRoot: string,
  targetPath: RepositoryPath,
  intentId: RunEventId,
): void => requireProposalTemporaryAbsent(ensureInsideRoot(repositoryRoot, targetPath, true), intentId);
export const requireProposalIntentPostimage = (
  repositoryRoot: string,
  targetPath: RepositoryPath,
  intent: Pick<RunEvent, "event">,
): Uint8Array => {
  const identity = intent.event;
  if (identity.tag !== "ARTIFACT_PROPOSAL_ADOPTION_REQUESTED" || !("postimageSha256" in identity)) {
    throw new TypeError("proposal adoption intent mode/postimage is unproved");
  }
  const target = ensureInsideRoot(repositoryRoot, targetPath, false);
  const observed = new Uint8Array(readFileSync(target));
  const mode = (lstatSync(target).mode & 0o111) === 0 ? "100644" : "100755";
  if (sha256(observed) !== identity.postimageSha256 || mode !== (identity.baseGitMode ?? "100644")) {
    throw new TypeError("proposal target differs from durable intent postimage or mode");
  }
  return observed;
};
export const adoptProposalPatch = async (
  repositoryRoot: string,
  targetPath: RepositoryPath,
  baseSha256: Sha256 | null,
  unifiedDiff: string,
  intent: Pick<RunEvent, "id" | "event">,
  verified?: ProposalPatchVerification,
): Promise<Sha256> => {
  const identity = intent.event;
  if (
    identity.tag !== "ARTIFACT_PROPOSAL_ADOPTION_REQUESTED" ||
    !("postimageSha256" in identity) ||
    !proposalBaseModeMatches(baseSha256, identity.baseGitMode)
  ) {
    throw new TypeError("proposal adoption intent mode/postimage is unproved");
  }
  const canonicalTarget = RepositoryPathSchema.parse(targetPath);
  const patch = new TextEncoder().encode(unifiedDiff);
  const target = ensureInsideRoot(repositoryRoot, canonicalTarget, baseSha256 === null);
  await requireProposalPatchTarget(repositoryRoot, patch, canonicalTarget);
  const requireIntent = (verification: ProposalPatchVerification): void => {
    if (
      verification.baseGitMode !== identity.baseGitMode ||
      verification.postimageSha256 !== identity.postimageSha256 ||
      sha256(verification.postimage) !== identity.postimageSha256
    ) {
      throw new TypeError("proposal verification differs from durable intent");
    }
  };
  if (verified !== undefined) requireIntent(verified);
  const reconcileApplied = async (): Promise<Sha256> => {
    const observed = requireProposalIntentPostimage(repositoryRoot, canonicalTarget, intent);
    const observedMode = lstatSync(target).mode & 0o777;
    const scratch = mkdtempSync(join(tmpdir(), "order-proposal-reconcile-"));
    try {
      createWorkingTreeFileExclusive(scratch, canonicalTarget, observed);
      chmodSync(join(scratch, canonicalTarget), observedMode);
      await runGit(scratch, ["apply", "--reverse", "--check", "--binary", "-"], patch);
      await runGit(scratch, ["apply", "--reverse", "--binary", "-"], patch);
      // Reverse application of a new-file patch can remove its empty parent
      // directories as well. Prove absence in the isolated scratch tree.
      if (
        baseSha256 === null
          ? lstatSync(join(scratch, canonicalTarget), { throwIfNoEntry: false }) !== undefined
          : sha256(readWorkingTreeFile(scratch, canonicalTarget)) !== Sha256Schema.parse(baseSha256)
      ) {
        throw new TypeError("proposal reconstructed base does not match recorded base");
      }
      const recovered = baseSha256 === null ? null : readWorkingTreeFile(scratch, canonicalTarget);
      const interpreted = interpretMarkdownProposal(canonicalTarget, baseSha256, recovered, unifiedDiff);
      if (interpreted.kind === "failure") throw new TypeError(interpreted.reason);
      if (!byteEqual(interpreted.postimage, observed))
        throw new TypeError("observed target differs from exact proposal interpretation");
      await runGit(scratch, ["apply", "--check", "--binary", "-"], patch);
      await runGit(scratch, ["apply", "--binary", "-"], patch);
      const replayMode = lstatSync(join(scratch, canonicalTarget)).mode;
      if (
        !byteEqual(readWorkingTreeFile(scratch, canonicalTarget), observed) ||
        (replayMode & 0o111) !== (observedMode & 0o111)
      ) {
        throw new TypeError("proposal forward replay does not match observed target bytes and Git mode");
      }
      if (
        !byteEqual(readWorkingTreeFile(repositoryRoot, canonicalTarget), observed) ||
        (lstatSync(target).mode & 0o777) !== observedMode
      ) {
        throw new TypeError("proposal target changed during adoption reconciliation");
      }
      return settleProposalFilePublication(
        target,
        intent.id,
        baseSha256,
        identity.baseGitMode,
        identity.postimageSha256,
        observed,
        true,
      );
    } finally {
      rmSync(scratch, { recursive: true, force: true });
    }
  };

  if (lstatSync(target, { throwIfNoEntry: false }) !== undefined) {
    const currentHash = sha256(readWorkingTreeFile(repositoryRoot, canonicalTarget));
    if (currentHash === identity.postimageSha256 || currentHash !== baseSha256) {
      return reconcileApplied();
    }
  }
  // A new intent consumes the original scratch-proved bytes. Recovery may
  // reconstruct them only from the exact admitted base and compare against the
  // persisted intent before performing any publication.
  const verification =
    verified ?? (await previewProposalPatch(repositoryRoot, canonicalTarget, target, baseSha256, patch, unifiedDiff));
  requireIntent(verification);
  return settleProposalFilePublication(
    target,
    intent.id,
    baseSha256,
    identity.baseGitMode,
    identity.postimageSha256,
    verification.postimage,
    false,
  );
};
// Current content-bearing adoption. No diff parsing or Git-scratch replay:
// the immutable content text is the admitted postimage and the existing
// file-write owner performs the guarded, crash-atomic publication/read-back.
export const adoptProposalContent = (
  repositoryRoot: string,
  targetPath: RepositoryPath,
  baseSha256: Sha256 | null,
  content: string,
  intent: Pick<RunEvent, "id" | "event">,
  verified?: ProposalPatchVerification,
): Sha256 => {
  const identity = intent.event;
  if (
    identity.tag !== "ARTIFACT_PROPOSAL_ADOPTION_REQUESTED" ||
    !("postimageSha256" in identity) ||
    !proposalBaseModeMatches(baseSha256, identity.baseGitMode)
  ) {
    throw new TypeError("proposal adoption intent mode/postimage is unproved");
  }
  const canonicalTarget = RepositoryPathSchema.parse(targetPath);
  const target = ensureInsideRoot(repositoryRoot, canonicalTarget, baseSha256 === null);
  // Recovery has no re-readable base; derive the proof from the immutable
  // content and the durable intent rather than re-reading a published target.
  const verification =
    verified ??
    (() => {
      const postimage = exactContentBytes(content);
      const postimageSha256 = sha256(postimage);
      if (postimageSha256 !== identity.postimageSha256)
        throw new TypeError("proposal content differs from durable intent postimage");
      return { baseGitMode: identity.baseGitMode, postimage, postimageSha256 };
    })();
  if (
    verification.baseGitMode !== identity.baseGitMode ||
    verification.postimageSha256 !== identity.postimageSha256 ||
    sha256(verification.postimage) !== identity.postimageSha256
  )
    throw new TypeError("proposal verification differs from durable intent");
  const stat = lstatSync(target, { throwIfNoEntry: false });
  const dispositionOnly =
    (stat?.isFile() ?? false) && sha256(new Uint8Array(readFileSync(target))) === identity.postimageSha256;
  return settleProposalFilePublication(
    target,
    intent.id,
    baseSha256,
    identity.baseGitMode,
    identity.postimageSha256,
    verification.postimage,
    dispositionOnly,
  );
};
