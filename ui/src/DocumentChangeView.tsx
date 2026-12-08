import { CodeBlock } from "@astryxdesign/core/CodeBlock";
import { Markdown } from "@astryxdesign/core/Markdown";
import { markdownLanguage } from "@codemirror/lang-markdown";
import { useMemo } from "react";

import type { MarkdownProposalInterpretation } from "../../src/core/markdown-proposal.ts";

import {
  classifyProposalChangeSegments,
  type MarkdownBlockParser,
  type MarkdownStructuralBlock,
  type ProposalChangeRun,
  type ProposalChangeSegment,
} from "./document-change-presentation.ts";
import { WorkbenchDisclosure } from "./primitives/WorkbenchDisclosure.tsx";
import { WorkbenchState } from "./primitives/WorkbenchState.tsx";

// The pinned public Markdown language parser supplies the exact top-level
// structural spans of the already reconstructed original/postimage text. Only
// the language parser is imported here: no editor, view, command or state
// package enters this presentation owner.
const pinnedMarkdownBlocks: MarkdownBlockParser = (text) => {
  if (text.length === 0) return [];
  const blocks: MarkdownStructuralBlock[] = [];
  const tree = markdownLanguage.parser.parse(text);
  for (let node = tree.topNode.firstChild; node !== null; node = node.nextSibling) {
    blocks.push({ from: node.from, to: node.to, type: node.type.name });
  }
  return blocks;
};

const fallbackSegments = (run: ProposalChangeRun): readonly ProposalChangeSegment[] => [
  { kind: run.kind, text: run.text, structural: false },
];

export const DocumentChangeView = ({
  interpretation,
  unifiedDiff,
}: Readonly<{
  interpretation: MarkdownProposalInterpretation | null;
  unifiedDiff: string;
}>) => {
  const segments = useMemo(
    () =>
      interpretation?.kind === "success"
        ? classifyProposalChangeSegments(interpretation.runs, pinnedMarkdownBlocks)
        : [],
    [interpretation],
  );

  return (
    <div className="order-document-change-view" data-testid="document-change-view">
      {interpretation?.kind !== "success" ? (
        <WorkbenchState
          kind="error"
          title="Proposed document could not be reconstructed"
          description={interpretation?.reason ?? "Exact base unavailable. The exact patch remains inspectable."}
        />
      ) : (
        <section className="order-document-change-proposed" aria-label="Proposed document">
          <header className="order-document-change-heading">
            <h4>Proposed document</h4>
          </header>
          <div className="order-document-change-content">
            {interpretation.runs.map((run, index) => {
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
            {interpretation.postimage.length === 0 && <p>The proposed document is empty.</p>}
          </div>
        </section>
      )}
      <WorkbenchDisclosure
        label="View exact diff"
        content={
          <CodeBlock
            code={unifiedDiff}
            language="diff"
            isDiff
            isWrapped
            hasCopyButton
            container="section"
            width="100%"
          />
        }
      />
    </div>
  );
};
