// SD-02C: presentation-only structural classification of the exact change runs
// produced by interpretMarkdownProposal. This never reinterprets the patch,
// relocates content, changes a run's bytes/order/kind or participates in the
// Adopt/Reject decision. It only decides how each run is presented: a complete
// independent structural unit may render through the canonical Markdown leaf,
// anything else keeps its exact pre-wrapped source text.
export type ProposalChangeRun = Readonly<{
  kind: "context" | "removed" | "added";
  text: string;
}>;

export type MarkdownStructuralBlock = Readonly<{
  from: number;
  to: number;
  type: string;
}>;

export type ProposalChangeSegment = Readonly<{
  kind: ProposalChangeRun["kind"];
  text: string;
  structural: boolean;
}>;

export type MarkdownBlockParser = (text: string) => readonly MarkdownStructuralBlock[];

// Block kinds whose complete rendering is self-contained and shows the changed
// literal. Tables, HTML, comments and link-reference definitions are excluded:
// their rendered form can suppress or restructure exact source, so they keep
// the exact text fallback.
const structuralBlockTypes: ReadonlySet<string> = new Set([
  "ATXHeading1",
  "ATXHeading2",
  "ATXHeading3",
  "ATXHeading4",
  "ATXHeading5",
  "ATXHeading6",
  "SetextHeading1",
  "SetextHeading2",
  "Paragraph",
  "BulletList",
  "OrderedList",
  "Blockquote",
  "FencedCode",
  "CodeBlock",
  "HorizontalRule",
]);

// A block is independently renderable only when its own bytes contain no
// construct whose rendering can hide source: raw HTML/comment syntax, a link
// reference definition or a footnote. Continuation dependencies are rejected
// separately by requiring the block to be enclosed by the run.
const blockSourceIsSelfContained = (source: string): boolean =>
  !/<[A-Za-z!/?]/.test(source) && !/^[ \t]*(?:[-*+]|\d+[.)])?[ \t]*\[[^\]]+\]:/m.test(source) && !/\[\^/.test(source);

const structuralIntervals = (
  blocks: readonly MarkdownStructuralBlock[],
  runText: string,
  runStart: number,
  runLength: number,
): readonly Readonly<{ from: number; to: number; type: string }>[] =>
  blocks.flatMap((block) => {
    const from = block.from - runStart;
    const to = block.to - runStart;
    if (from < 0 || to > runLength || to <= from) return [];
    if (!structuralBlockTypes.has(block.type)) return [];
    if (!blockSourceIsSelfContained(runText.slice(from, to))) return [];
    return [{ from, to, type: block.type }];
  });

const mergeContiguous = (
  intervals: readonly Readonly<{ from: number; to: number }>[],
): readonly Readonly<{ from: number; to: number }>[] => {
  const sorted = [...intervals].sort((left, right) => left.from - right.from);
  const merged: { from: number; to: number }[] = [];
  for (const interval of sorted) {
    const last = merged.at(-1);
    if (last !== undefined && interval.from <= last.to) last.to = Math.max(last.to, interval.to);
    else merged.push({ from: interval.from, to: interval.to });
  }
  return merged;
};

// Blank-line separators belong to the structural unit they separate. Attaching
// them to a rendered block keeps the visible source complete without emitting
// stray whitespace-only text regions.
const absorbSeparators = (
  text: string,
  intervals: readonly Readonly<{ from: number; to: number }>[],
): readonly Readonly<{ from: number; to: number }>[] => {
  const result = intervals.map((interval) => ({ from: interval.from, to: interval.to }));
  for (let index = 0; index < result.length; index += 1) {
    const current = result[index]!;
    const previousEnd = index === 0 ? 0 : result[index - 1]?.to;
    const nextStart = index === result.length - 1 ? text.length : result[index + 1]?.from;
    while (current.from > previousEnd && /[ \t\r\n]/.test(text[current.from - 1]!)) current.from -= 1;
    while (current.to < nextStart && /[ \t\r\n]/.test(text[current.to]!)) current.to += 1;
  }
  return result;
};

const segmentsForRun = (
  run: ProposalChangeRun,
  intervals: readonly Readonly<{ from: number; to: number }>[],
): readonly ProposalChangeSegment[] => {
  const segments: ProposalChangeSegment[] = [];
  let position = 0;
  for (const interval of intervals) {
    if (interval.from > position) {
      segments.push({ kind: run.kind, text: run.text.slice(position, interval.from), structural: false });
    }
    segments.push({ kind: run.kind, text: run.text.slice(interval.from, interval.to), structural: true });
    position = interval.to;
  }
  if (position < run.text.length) {
    segments.push({ kind: run.kind, text: run.text.slice(position), structural: false });
  }
  return segments;
};

export const classifyProposalChangeSegments = (
  runs: readonly ProposalChangeRun[],
  parseBlocks: MarkdownBlockParser,
): readonly (readonly ProposalChangeSegment[])[] => {
  if (runs.length === 0) return [];
  const original = runs.map((run) => (run.kind === "added" ? "" : run.text)).join("");
  const postimage = runs.map((run) => (run.kind === "removed" ? "" : run.text)).join("");
  const originalBlocks = runs.some((run) => run.kind !== "added") ? parseBlocks(original) : [];
  const postimageBlocks = runs.some((run) => run.kind !== "removed") ? parseBlocks(postimage) : [];
  let originalOffset = 0;
  let postimageOffset = 0;
  return runs.map((run) => {
    const inOriginal =
      run.kind === "added" ? [] : structuralIntervals(originalBlocks, run.text, originalOffset, run.text.length);
    const inPostimage =
      run.kind === "removed" ? [] : structuralIntervals(postimageBlocks, run.text, postimageOffset, run.text.length);
    // Unchanged context must be safe in both documents: the same run-local span
    // must delimit a complete block of the same kind in the original and the
    // postimage. Removed material is judged in the original and added material
    // in the postimage.
    const safe =
      run.kind === "context"
        ? inOriginal.filter((block) =>
            inPostimage.some(
              (other) => other.from === block.from && other.to === block.to && other.type === block.type,
            ),
          )
        : run.kind === "added"
          ? inPostimage
          : inOriginal;
    const segments = segmentsForRun(run, absorbSeparators(run.text, mergeContiguous(safe)));
    if (run.kind !== "added") originalOffset += run.text.length;
    if (run.kind !== "removed") postimageOffset += run.text.length;
    return segments;
  });
};
