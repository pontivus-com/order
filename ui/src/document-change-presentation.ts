// SD-02C: presentation-only projection of a CURRENT ARTIFACT_PROPOSAL_CREATED's
// exact `content` against the exact canonical base. Changed regions are derived
// from those two canonical text strings only: no model-authored unified-diff
// syntax is parsed, no content is relocated or reordered, and nothing here
// participates in the Adopt/Reject decision. The derived runs only decide how
// the complete proposed document is presented: a complete independent
// structural unit may render through the canonical Markdown leaf, anything
// else keeps its exact pre-wrapped source text.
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

// Exact line-level projection of the pinned base against the proposed content.
// Both inputs are canonical text; no patch syntax is involved. Newline endings
// stay attached to each line so rejoining context/added runs reproduces `content`
// byte-for-byte and rejoining context/removed runs reproduces the base.
const linesWithEndings = (text: string): readonly string[] => {
  if (text.length === 0) return [];
  const lines: string[] = [];
  let start = 0;
  for (let index = 0; index < text.length; index += 1) {
    if (text[index] === "\n") {
      lines.push(text.slice(start, index + 1));
      start = index + 1;
    }
  }
  if (start < text.length) lines.push(text.slice(start));
  return lines;
};

const appendRun = (runs: ProposalChangeRun[], kind: ProposalChangeRun["kind"], text: string): void => {
  const last = runs.at(-1);
  if (last !== undefined && last.kind === kind) runs[runs.length - 1] = { kind, text: last.text + text };
  else runs.push({ kind, text });
};

// Bounded fallback for very large documents: one contiguous changed region
// delimited by the exact common prefix/suffix. Still derived only from the two
// exact strings, so it remains presentation and never a diff authority.
const prefixSuffixRuns = (base: string, content: string): readonly ProposalChangeRun[] => {
  const before = linesWithEndings(base);
  const after = linesWithEndings(content);
  let prefix = 0;
  const sharedPrefix = Math.min(before.length, after.length);
  while (prefix < sharedPrefix && before[prefix] === after[prefix]) prefix += 1;
  let suffix = 0;
  const sharedSuffix = Math.min(before.length - prefix, after.length - prefix);
  while (suffix < sharedSuffix && before[before.length - 1 - suffix] === after[after.length - 1 - suffix]) suffix += 1;
  const runs: ProposalChangeRun[] = [];
  if (prefix > 0) appendRun(runs, "context", before.slice(0, prefix).join(""));
  const removed = before.slice(prefix, before.length - suffix).join("");
  if (removed.length > 0) appendRun(runs, "removed", removed);
  const added = after.slice(prefix, after.length - suffix).join("");
  if (added.length > 0) appendRun(runs, "added", added);
  if (suffix > 0) appendRun(runs, "context", after.slice(after.length - suffix).join(""));
  return runs;
};

const diffRuns = (base: string, content: string): readonly ProposalChangeRun[] => {
  const before = linesWithEndings(base);
  const after = linesWithEndings(content);
  const rows = before.length;
  const columns = after.length;
  if (rows * columns > 250_000) return prefixSuffixRuns(base, content);
  const table: number[][] = Array.from({ length: rows + 1 }, () => Array<number>(columns + 1).fill(0));
  for (let row = rows - 1; row >= 0; row -= 1) {
    for (let column = columns - 1; column >= 0; column -= 1) {
      table[row]![column] =
        before[row] === after[column]
          ? table[row + 1]![column + 1]! + 1
          : Math.max(table[row + 1]![column]!, table[row]![column + 1]!);
    }
  }
  const runs: ProposalChangeRun[] = [];
  let row = 0;
  let column = 0;
  while (row < rows || column < columns) {
    if (row < rows && column < columns && before[row] === after[column]) {
      appendRun(runs, "context", after[column]!);
      row += 1;
      column += 1;
    } else if (column < columns && (row === rows || table[row]![column + 1]! >= table[row + 1]![column]!)) {
      appendRun(runs, "added", after[column]!);
      column += 1;
    } else {
      appendRun(runs, "removed", before[row]!);
      row += 1;
    }
  }
  return runs;
};

// `base === null` means an intentionally absent base (a new document, so every
// line is added); `base === undefined` means the exact base could not be read,
// so the complete content stays inspectable without claimed change markers.
export type DocumentChangeProjection = Readonly<{
  content: string;
  base: string | null | undefined;
  runs: readonly ProposalChangeRun[];
}>;

export const projectDocumentChange = (content: string, base: string | null | undefined): DocumentChangeProjection => ({
  content,
  base,
  runs:
    base === undefined
      ? content.length === 0
        ? []
        : [{ kind: "context", text: content }]
      : diffRuns(base ?? "", content),
});

// No diff text is generated here. A secondary exact diff is presentation owned
// by Git from the exact base and proposal content; adding a browser-side diff
// generator would require §18 route/transport alignment and is not authorized.
