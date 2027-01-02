import { lstatSync, readFileSync } from "node:fs";
import {
  type RepositoryPath,
  RepositoryPathSchema,
  type RunEvent,
  type RunEventId,
  type Sha256,
  Sha256Schema,
} from "../core/contracts.ts";
import {
  proposalBaseModeMatches,
  requireProposalTemporaryAbsent,
  settleProposalFilePublication,
} from "./file-write.ts";
import { ensureInsideRoot, runGit, utf8 } from "./repository.ts";
import { sha256 } from "./runtime.ts";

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
export type ProposalPatchVerification = Readonly<{
  baseGitMode: "100644" | "100755" | null;
  postimage: Uint8Array;
  postimageSha256: Sha256;
}>;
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
  revalidation = false,
): ProposalPatchVerification => {
  const canonicalTarget = RepositoryPathSchema.parse(targetPath);
  const target = ensureInsideRoot(repositoryRoot, canonicalTarget, baseSha256 === null);
  const base = readProposalBase(repositoryRoot, canonicalTarget, baseSha256);
  const stat = base === null ? undefined : lstatSync(target, { throwIfNoEntry: false });
  if (base !== null && (stat === undefined || !stat.isFile()))
    throw new TypeError("proposal target must be an existing regular file");
  const postimage = exactContentBytes(content);
  const postimageSha256 = sha256(postimage);
  if (revalidation && baseSha256 !== postimageSha256) throw new TypeError("revalidation must preserve exact bytes");
  if (!revalidation && baseSha256 !== null && postimageSha256 === Sha256Schema.parse(baseSha256))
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
