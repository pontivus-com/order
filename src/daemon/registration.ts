import { canonicalJson } from "../core/canonical.ts";
import type {
  ArtifactProposalCreatedContent,
  ReadinessGap,
  Registration,
  RepositoryPath,
  RunEvent,
  WorkItem,
} from "../core/contracts.ts";
import { requireEligibleRegistration, type ResolvedProjectAuthority } from "../core/governance.ts";
import { isDeliverySchema, workItemDocumentPath } from "../core/work-item-source.ts";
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

export const manifestPath = "pontivus-order.toml";
export const publicationPaths = (proposal: ArtifactProposalCreatedContent) => {
  const paths = proposal.assessment?.edits.map((e) => e.targetPath) ?? [proposal.targetPath];
  if (proposal.registration) paths.push(manifestPath, ...proposal.registration.additions.map((a) => a.source));
  return [...new Set(paths)].sort();
};

export const prepareProposalRegistration = (item: WorkItem, proposal: ArtifactProposalCreatedContent) => {
  if (proposal.registration || proposal.assessment?.edits.some((e) => e.revalidate))
    throw new TypeError("registration bytes and revalidation belong to Order");
  const { registrationRequest, ...rest } = proposal;
  if (!registrationRequest) return proposal;
  const registration = prepareRegistration(readWorkingTreeFile(item.repositoryRoot, manifestPath), registrationRequest);
  return registration.baseSha256 === registration.postimageSha256 ? rest : { ...rest, registration };
};

export const checkRegistration = (
  item: WorkItem,
  p: Pick<ArtifactProposalCreatedContent, "role" | "content" | "assessment" | "registration" | "registrationRequest">,
  authority: ResolvedProjectAuthority,
  preview?: { gaps: ReadinessGap[]; manifestHash: string; registrationRequest?: Registration["additions"] },
  requested?: Registration["additions"],
) => {
  const r = p.registration;
  if (r && !isDeliverySchema(item.schemaId)) throw new TypeError("registration requires a delivery WorkItem");
  const snapshot = readProjectManifestSnapshot(item.repositoryRoot);
  if (preview && snapshot.sha256 !== preview.manifestHash) throw new TypeError("reviewed manifest changed");
  if (p.registrationRequest) throw new TypeError("unprepared registration");
  if (
    r &&
    (snapshot.sha256 !== r.baseSha256 ||
      (!preview &&
        canonicalJson(prepareRegistration(readWorkingTreeFile(item.repositoryRoot, manifestPath), r.additions)) !==
          canonicalJson(r)))
  )
    throw new TypeError("registration no longer matches reviewed manifest");
  const path = workItemDocumentPath(snapshot.manifest.workItems.root, item.id, "R2");
  const edited = p.role === "R2" ? p.content : p.assessment?.edits.find((e) => e.owner === "R2")?.content;
  if (r || ((edited !== undefined || preview) && isDeliverySchema(item.schemaId))) {
    const sources = new Map<string, { content: string; sha256: string }>();
    const read = (source: RepositoryPath) => {
      const bytes =
        source === path && edited !== undefined
          ? new TextEncoder().encode(edited)
          : readWorkingTreeFile(item.repositoryRoot, source);
      return { content: new TextDecoder("utf-8", { fatal: true }).decode(bytes), sha256: sha256(bytes) };
    };
    const additions = preview?.registrationRequest ?? requested ?? r?.additions ?? [];
    const candidates = preview
      ? authority.layers.flatMap((l) => (l.layer === "p3" ? l.sources.filter((s) => s.endsWith(".md")) : []))
      : [];
    for (const source of new Set([...additions.map((a) => a.source), path, ...candidates])) {
      if (source !== path && !authority.layers.some((l) => l.layer === "p3" && l.sources.includes(source)))
        throw new TypeError("unselected registration source");
      sources.set(source, read(source));
    }
    const missing = requireEligibleRegistration(
      authority,
      additions,
      sources,
      sources.get(path)!.content,
      path,
      !!preview,
    );
    preview?.gaps.push(...missing);
  }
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
  const r = proposal.registration;
  const i = intent.event;
  if (i.tag !== "ARTIFACT_PROPOSAL_ADOPTION_REQUESTED" || !!r !== !!i.registration)
    throw new TypeError("incorrect registration intent");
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
    const base =
      proposal.role === "R2" && proposal.targetPath === addition.source
        ? proposal.baseSha256
        : proposal.assessment?.edits.find((e) => e.targetPath === addition.source)?.baseSha256;
    if (digest !== addition.sourceSha256 && (current !== r.baseSha256 || digest !== base))
      throw new TypeError("registered source changed");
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
  return file;
};

export const publishRegistration = (item: WorkItem, intent: RunEvent, proposal: ArtifactProposalCreatedContent) => {
  const file = inspectRegistrationIntent(item, intent, proposal),
    r = proposal.registration;
  if (!file || !r) return;
  const root = item.repositoryRoot;
  for (const addition of r.additions)
    if (sha256(readWorkingTreeFile(root, addition.source)) !== addition.sourceSha256)
      throw new TypeError("registered source not published");
  adoptProposalContent(root, manifestPath, r.baseSha256, r.content, file);
  requireProposalIntentPostimage(root, manifestPath, file);
  requireProposalIntentStagingAbsent(root, manifestPath, intent.id);
};
