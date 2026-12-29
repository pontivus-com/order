import { Markdown } from "@astryxdesign/core/Markdown";
import { useMemo } from "react";
import { pinnedMarkdownBlocks } from "../../src/core/markdown-blocks.ts";

import {
  classifyProposalChangeSegments,
  type ProposalChangeRun,
  type ProposalChangeSegment,
  projectDocumentChange,
} from "./document-change-presentation.ts";
import { WorkbenchDisclosure } from "./primitives/WorkbenchDisclosure.tsx";

const fallbackSegments = (run: ProposalChangeRun): readonly ProposalChangeSegment[] => [
  { kind: run.kind, text: run.text, structural: false },
];

export const DocumentChangeView = ({
  content,
  base,
}: Readonly<{
  content: string;
  base: string | null | undefined;
}>) => {
  // The complete proposed document is the primary surface. Changed regions are
  // marked by projecting the exact content against the exact pinned base; no
  // model-authored patch syntax is read. When the base could not be read, the
  // complete content is shown without claimed change markers.
  const projection = useMemo(() => projectDocumentChange(content, base), [content, base]);
  const segments = useMemo(() => classifyProposalChangeSegments(projection.runs, pinnedMarkdownBlocks), [projection]);

  return (
    <div className="order-document-change-view" data-testid="document-change-view">
      <section className="order-document-change-proposed" aria-label="Proposed document">
        <header className="order-document-change-heading">
          <h4>Proposed document</h4>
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
                {renderSegments}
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
