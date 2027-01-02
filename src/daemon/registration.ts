import { manifestPath, publicationRegistration } from "../core/stage-admission.ts";
import { canonicalJson } from "../core/canonical.ts";
import type { ArtifactProposalCreatedContent, Registration, RunEvent, WorkItem } from "../core/contracts.ts";
import type { ResolvedProjectAuthority } from "../core/governance.ts";
import { isDeliverySchema } from "../core/work-item-source.ts";
import { prepareRegistration } from "../shell/registration.ts";
import { readWorkingTreeFile } from "../shell/repository.ts";
import { sha256 } from "../shell/runtime.ts";
import {
  adoptProposalContent,
  verifyProposalContentAdoption,
  requireProposalIntentPostimage,
  requireProposalIntentStagingAbsent,
} from "../shell/proposal-patch.ts";
import { parseProjectManifestText, readProjectManifestSnapshot } from "../shell/project.ts";

export const prepareProposalRegistration = (item: WorkItem, request?: Registration["additions"]) => {
  if (!request) return undefined;
  const registration = prepareRegistration(readWorkingTreeFile(item.repositoryRoot, manifestPath), request);
  return registration.baseSha256 === registration.postimageSha256 ? undefined : registration;
};

export const checkRegistration = (
  item: WorkItem,
  p: ArtifactProposalCreatedContent,
  authority: ResolvedProjectAuthority,
) => {
  const r = p.registration;
  if (r && !isDeliverySchema(item.schemaId)) throw new TypeError("registration requires a delivery WorkItem");
  const snapshot = readProjectManifestSnapshot(item.repositoryRoot);
  if (
    r &&
    (snapshot.sha256 !== r.baseSha256 ||
      canonicalJson(prepareRegistration(readWorkingTreeFile(item.repositoryRoot, manifestPath), r.additions)) !==
        canonicalJson(r))
  )
    throw new TypeError("registration no longer matches reviewed manifest");
  if (r && p.role !== "R2" && p.role !== "R3") throw new TypeError("Unexpected registration owner");
  for (const { source, sha256: expected } of authority.p3Declarations)
    if (sha256(readWorkingTreeFile(item.repositoryRoot, source)) !== expected)
      throw new TypeError("Selected P3 source changed before registration: " + source);
  return r ? parseProjectManifestText(r.content) : snapshot.manifest;
};

export const registrationIntent = (item: WorkItem, r?: Registration) => {
  if (!r) return {};
  const proof = verifyProposalContentAdoption(item.repositoryRoot, manifestPath, r.baseSha256, r.content);
  if (!proof.baseGitMode || proof.postimageSha256 !== r.postimageSha256)
    throw new TypeError("registration base or result changed");
  return { registration: { baseGitMode: proof.baseGitMode, postimageSha256: r.postimageSha256 } };
};

export const inspectRegistrationIntent = (
  item: WorkItem,
  intent: RunEvent,
  proposal: ArtifactProposalCreatedContent,
) => {
  const i = intent.event;
  if (i.tag !== "ARTIFACT_PROPOSAL_ADOPTION_REQUESTED") throw new TypeError("incorrect registration intent");
  const r = publicationRegistration(proposal, "members" in i ? "REPAIR" : "REVIEW");
  if ("postimageSha256" in i) {
    if (r) throw new TypeError("Project approval cannot carry registration");
    return;
  }
  if (!!r !== !!i.registration) throw new TypeError("incorrect registration intent");
  if (!r || !i.registration) return;
  const root = item.repositoryRoot;
  if (canonicalJson(prepareRegistration(new TextEncoder().encode(r.baseContent), r.additions)) !== canonicalJson(r))
    throw new TypeError("registration payload changed");
  const current = sha256(readWorkingTreeFile(root, manifestPath));
  if (current !== r.baseSha256 && current !== r.postimageSha256)
    throw new TypeError("foreign manifest during registration");
  if (
    current === r.baseSha256 &&
    canonicalJson(registrationIntent(item, r).registration) !== canonicalJson(i.registration)
  )
    throw new TypeError("registration mode changed");
  for (const addition of r.additions) {
    const digest = sha256(readWorkingTreeFile(root, addition.source));
    if (digest !== addition.sourceSha256) throw new TypeError("registered source changed");
  }
  const file = {
    id: intent.id,
    event: {
      tag: i.tag,
      proposalEventId: i.proposalEventId,
      stageDecisionEventId: i.stageDecisionEventId,
      ...i.registration,
    },
  };
  if (file.event.postimageSha256 !== r.postimageSha256) throw new TypeError("registration postimage changed");
  if (current === r.postimageSha256) requireProposalIntentPostimage(root, manifestPath, file);
  return { file, registration: r };
};

export const publishRegistration = (item: WorkItem, intent: RunEvent, proposal: ArtifactProposalCreatedContent) => {
  const proof = inspectRegistrationIntent(item, intent, proposal);
  if (!proof) return;
  const { file, registration: r } = proof;
  const root = item.repositoryRoot;
  for (const addition of r.additions)
    if (sha256(readWorkingTreeFile(root, addition.source)) !== addition.sourceSha256)
      throw new TypeError("registered source not published");
  adoptProposalContent(root, manifestPath, r.baseSha256, r.content, file);
  requireProposalIntentPostimage(root, manifestPath, file);
  requireProposalIntentStagingAbsent(root, manifestPath, intent.id);
};
