import { CodeBlock } from "@astryxdesign/core/CodeBlock";
import { Markdown } from "@astryxdesign/core/Markdown";
import type { MarkdownProposalInterpretation } from "../../src/core/markdown-proposal.ts";

import { WorkbenchDisclosure } from "./primitives/WorkbenchDisclosure.tsx";
import { WorkbenchState } from "./primitives/WorkbenchState.tsx";

export const DocumentChangeView = ({
  interpretation,
  unifiedDiff,
}: Readonly<{
  interpretation: MarkdownProposalInterpretation | null;
  unifiedDiff: string;
}>) => (
  <div className="order-document-change-view" data-testid="document-change-view">
    {interpretation?.kind !== "success" ? (
      <WorkbenchState kind="error" title="Proposed document could not be reconstructed"
        description={interpretation?.reason ?? "Exact base unavailable. The exact patch remains inspectable."} />
    ) : (
      <section className="order-document-change-proposed" aria-label="Proposed document">
        <header className="order-document-change-heading"><h4>Proposed document</h4></header>
        <div className="order-document-change-content">
          {interpretation.runs.map((run, index) => run.kind === "context" ? (
            <div className="order-document-change-context" key={index}>
              <div className="order-document-change-text">{run.text}</div>
              {!run.text.endsWith("\n") && <small>No newline at end of file</small>}
            </div>
          ) : (
            <section className="order-document-change-region" data-testid="document-change-region"
              data-change={run.kind} key={index} aria-label={run.kind === "added" ? "Added" : "Removed"}>
              <div className="order-document-change-region-label">
                <strong>{run.kind === "added" ? "Added (+)" : "Removed (−)"}</strong>
              </div>
              {/* An entire added/removed document is an independent Markdown
                  unit. Mixed runs may cross fences, lists, tables or references:
                  render exact text instead of reparsing fragments. */}
              {interpretation.runs.length === 1 ? (
                <div className="order-document-change-whole">
                  <Markdown contentWidth="var(--order-prose-max-width)" contentAlign="start">{run.text}</Markdown>
                  <WorkbenchDisclosure label="View exact changed source" content={
                    <div className="order-document-change-text">{run.text}</div>
                  } />
                </div>
              ) : (
                <div className="order-document-change-text">{run.text}</div>
              )}
              {!run.text.endsWith("\n") && <small>No newline at end of file</small>}
            </section>
          ))}
          {interpretation.postimage.length === 0 && <p>The proposed document is empty.</p>}
        </div>
      </section>
    )}
    <WorkbenchDisclosure label="View exact diff" content={
      <CodeBlock code={unifiedDiff} language="diff" isDiff isWrapped hasCopyButton container="section" width="100%" />
    } />
  </div>
);
