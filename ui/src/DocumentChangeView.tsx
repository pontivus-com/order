import { Markdown } from "@astryxdesign/core/Markdown";
import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import type { ArtifactProposalCreatedContent } from "../../src/core/contracts.ts";
import { pinnedMarkdownBlocks } from "../../src/core/markdown-blocks.ts";

import {
  classifyProposalChangeSegments,
  type ProposalChangeRun,
  type ProposalChangeSegment,
  projectDocumentChange,
} from "./document-change-presentation.ts";
import { WorkbenchDisclosure } from "./primitives/WorkbenchDisclosure.tsx";
import { reviewedDigest } from "./useWorkItemObservation.ts";

const fallbackSegments = (run: ProposalChangeRun): readonly ProposalChangeSegment[] => [
  { kind: run.kind, text: run.text, structural: false },
];

export const DocumentChangeView = ({
  content,
  base,
  format = "markdown",
}: Readonly<{
  content: string;
  base: string | null | undefined;
  format?: "markdown" | "toml";
}>) => {
  // The complete proposed document is the primary surface. Changed regions are
  // marked by projecting the exact content against the exact pinned base; no
  // model-authored patch syntax is read. When the base could not be read, the
  // complete content is shown without claimed change markers.
  const projection = useMemo(() => projectDocumentChange(content, base), [content, base]);
  const segments = useMemo(
    () => (format === "toml" ? [] : classifyProposalChangeSegments(projection.runs, pinnedMarkdownBlocks)),
    [projection, format],
  );
  const title = format === "toml" ? "Project requirement registrations in pontivus-order.toml" : "Proposed document";

  return (
    <div className="order-document-change-view" data-testid="document-change-view">
      <section className="order-document-change-proposed" aria-label={title}>
        <header className="order-document-change-heading">
          <h4>{title}</h4>
        </header>
        <div className="order-document-change-content">
          {projection.runs.map((run, index) => {
            const runSegments = segments[index] ?? fallbackSegments(run);
            // A changed run whose every byte is one complete independently
            // renderable unit renders once and keeps its exact source one
            // disclosure away. Unchanged context needs no source disclosure.
            const wholeStructural =
              run.kind !== "context" && runSegments.length === 1 && runSegments[0]?.structural === true;
            const body = runSegments.map((segment, segmentIndex) =>
              segment.structural ? (
                <div className="order-document-change-block" data-testid="document-change-block" key={segmentIndex}>
                  <Markdown contentWidth="var(--order-prose-max-width)" contentAlign="start">
                    {segment.text}
                  </Markdown>
                </div>
              ) : (
                <div className="order-document-change-text" key={segmentIndex}>
                  {segment.text}
                </div>
              ),
            );
            const renderSegments = wholeStructural ? (
              <div className="order-document-change-whole">
                {body}
                <WorkbenchDisclosure
                  label="View exact changed source"
                  content={<div className="order-document-change-text">{run.text}</div>}
                />
              </div>
            ) : (
              body
            );
            return run.kind === "context" ? (
              <div className="order-document-change-context" key={index}>
                {format === "toml" ? (
                  <WorkbenchDisclosure label="Show unchanged TOML" content={renderSegments} />
                ) : (
                  renderSegments
                )}
                {!run.text.endsWith("\n") && <small>No newline at end of file</small>}
              </div>
            ) : (
              <section
                className="order-document-change-region"
                data-testid="document-change-region"
                data-change={run.kind}
                key={index}
                aria-label={run.kind === "added" ? "Added" : "Removed"}
              >
                <div className="order-document-change-region-label">
                  <strong>{run.kind === "added" ? "Added (+)" : "Removed (−)"}</strong>
                </div>
                {/* Every changed literal remains visible: complete safe structures
                    render structurally, incomplete or unsafe constructs keep
                    their exact pre-wrapped source text. */}
                {renderSegments}
                {!run.text.endsWith("\n") && <small>No newline at end of file</small>}
              </section>
            );
          })}
          {content.length === 0 && <p>The proposed document is empty.</p>}
        </div>
      </section>
    </div>
  );
};

export const RegistrationChange = ({
  proposal,
  eventId,
}: Readonly<{ proposal: ArtifactProposalCreatedContent; eventId: string }>) => {
  const { registration, assessment } = proposal;
  const unchanged = useQuery({
    queryKey: ["registeredRequirements", eventId],
    enabled: !!registration && proposal.role === "R2",
    queryFn: async () => (await reviewedDigest(new TextEncoder().encode(proposal.content))) === proposal.baseSha256,
    staleTime: Infinity,
    retry: false,
  });
  return registration ? (
    <div className="order-document-change-view" data-testid="registration-change">
      {(assessment ? !assessment.edits.some((edit) => !edit.revalidate) : unchanged.data) ? (
        <p>Only the project manifest changes. No WorkItem document is rewritten.</p>
      ) : null}
      <DocumentChangeView format="toml" base={registration.baseContent} content={registration.content} />
      <p>Registration rechecks affected dependencies. Other WorkItems may need a fresh review.</p>
      <WorkbenchDisclosure
        label="Inspect manifest and source hashes"
        content={
          <div className="order-document-change-text">
            <p>Original manifest {registration.baseSha256}</p>
            <p>Proposed manifest {registration.postimageSha256}</p>
            {registration.additions.map(({ key, source, sourceSha256 }) => (
              <p key={key}>
                {key} · {source} · {sourceSha256}
              </p>
            ))}
          </div>
        }
      />
    </div>
  ) : null;
};
