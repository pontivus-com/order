// Historical-only decode helper. This is the sole model-diff parser for
// RETAINED unifiedDiff proposal events and is consumed only by the historical
// Git-scratch application proof in src/shell/proposal-patch.ts. No current
// content-bearing ARTIFACT_PROPOSAL_CREATED path may import or call it: current
// proposals carry their complete text in `content` as exact UTF-8 bytes.
import { type RepositoryPath, RepositoryPathSchema, type Sha256 } from "./contracts.ts";

type ChangeRun = Readonly<{ kind: "context" | "removed" | "added"; text: string }>;
export type MarkdownProposalInterpretation =
  | Readonly<{ kind: "success"; runs: readonly ChangeRun[]; postimage: Uint8Array }>
  | Readonly<{ kind: "failure"; reason: string }>;

const encoder = new TextEncoder();
const decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
const invalid = (reason: string): never => {
  throw new TypeError(reason);
};

// Generate exact Git path spellings, including core.quotePath=true/false.
// Comparing with the admitted path avoids ambiguous splitting of spaces in a
// diff --git header and never interprets a path supplied by the patch as a target.
const gitPathSpellings = (path: string): readonly string[] => {
  const escapes: Readonly<Record<number, string>> = {
    7: "\\a",
    8: "\\b",
    9: "\\t",
    10: "\\n",
    11: "\\v",
    12: "\\f",
    13: "\\r",
    34: '\\"',
    92: "\\\\",
  };
  const quoted = (quoteHigh: boolean): string => {
    const parts: number[] = [];
    for (const byte of encoder.encode(path)) {
      const escape =
        escapes[byte] ??
        (byte < 32 || byte === 127 || (quoteHigh && byte >= 128) ? `\\${byte.toString(8).padStart(3, "0")}` : null);
      parts.push(...(escape === null ? [byte] : encoder.encode(escape)));
    }
    return `"${decoder.decode(Uint8Array.from(parts))}"`;
  };
  return [...new Set([...(/[\x00-\x1f\x7f"\\]/.test(path) ? [] : [path]), quoted(true), quoted(false)])];
};

const lineIndex = (start: number, count: number): number => {
  if (
    !Number.isSafeInteger(start) ||
    !Number.isSafeInteger(count) ||
    start < 0 ||
    count < 0 ||
    (start === 0 && count !== 0)
  ) {
    return invalid("invalid hunk range");
  }
  return count === 0 ? start : start - 1;
};

// The caller proves base identity/absence. This function is the sole exact
// text interpretation, not a replacement for independent Git effect checks.
export const interpretMarkdownProposal = (
  targetPath: RepositoryPath,
  baseSha256: Sha256 | null,
  base: Uint8Array | null,
  unifiedDiff: string,
): MarkdownProposalInterpretation => {
  try {
    if (!RepositoryPathSchema.safeParse(targetPath).success || !/\.md$/i.test(targetPath))
      return invalid("proposal target must be canonical Markdown");
    if ((baseSha256 === null) !== (base === null)) return invalid("base identity and presence disagree");
    const original = base === null ? "" : decoder.decode(base);
    if (
      original.includes("\0") ||
      unifiedDiff.includes("\0") ||
      decoder.decode(encoder.encode(unifiedDiff)) !== unifiedDiff ||
      !unifiedDiff.endsWith("\n")
    )
      return invalid("invalid UTF-8 text patch");
    const source = original.match(/[^\n]*\n|[^\n]+$/g) ?? [];
    const patch = unifiedDiff.slice(0, -1).split("\n");
    const before = gitPathSpellings(`a/${targetPath}`);
    const after = gitPathSpellings(`b/${targetPath}`);
    let cursor = 0;
    let gitHeader = false;
    let newFile = false;
    if (patch[cursor]?.startsWith("diff --git ")) {
      gitHeader = true;
      if (!before.some((a) => after.some((b) => patch[cursor] === `diff --git ${a} ${b}`)))
        return invalid("unexpected diff target");
      cursor++;
      if (patch[cursor]?.startsWith("new file mode ")) {
        if (base !== null || patch[cursor] !== "new file mode 100644") return invalid("unsupported new file mode");
        newFile = true;
        cursor++;
      }
      if (patch[cursor]?.startsWith("index ")) {
        const index = /^index ([0-9a-f]{4,64})\.\.([0-9a-f]{4,64})(?: (100644|100755))?$/.exec(patch[cursor]!);
        if (
          index === null ||
          /^0+$/.test(index[1]!) !== newFile ||
          /^0+$/.test(index[2]!) ||
          (newFile && index[3] !== undefined && index[3] !== "100644")
        )
          return invalid("unsupported index metadata");
        cursor++;
        // Git represents a newly created empty regular file without hunks.
        if (
          newFile &&
          cursor === patch.length &&
          ("e69de29bb2d1d6434b8b29ae775ad8c2e48c5391".startsWith(index[2]!) ||
            "473a0f4c3be8a93681a267e3b1e9a7dcda1185436fe141f7749120a303721813".startsWith(index[2]!))
        )
          return { kind: "success", runs: [], postimage: encoder.encode("") };
      }
    }
    const matches = (line: string | undefined, prefix: string, spellings: readonly string[]): boolean =>
      spellings.some((path) => line === prefix + path || line === `${prefix + path}\t`);
    if (gitHeader && newFile !== (base === null)) return invalid("new file metadata disagrees with base");
    if (
      !matches(patch[cursor++], "--- ", base === null ? ["/dev/null"] : before) ||
      !matches(patch[cursor++], "+++ ", after)
    )
      return invalid("unexpected patch paths or metadata");
    const runs: ChangeRun[] = [];
    const result: string[] = [];
    let oldPosition = 0;
    let targetTerminated = true;
    let changed = false;
    const append = (kind: ChangeRun["kind"], text: string): void => {
      if (kind !== "removed") {
        if (!targetTerminated) invalid("target lines follow unterminated EOF");
        result.push(text);
        targetTerminated = text.endsWith("\n");
      }
      const last = runs.at(-1);
      if (last?.kind === kind) runs[runs.length - 1] = { kind, text: last.text + text };
      else runs.push({ kind, text });
    };
    while (cursor < patch.length) {
      const hunk = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@(?: .*)?$/.exec(patch[cursor++]!);
      if (hunk === null) return invalid("expected a single-target text hunk");
      let oldRemaining = Number(hunk[2] ?? "1");
      let newRemaining = Number(hunk[4] ?? "1");
      const start = lineIndex(Number(hunk[1]), oldRemaining);
      const newStart = lineIndex(Number(hunk[3]), newRemaining);
      // Git line coordinates describe LF-delimited lines, not Unicode
      // code points or normalized Markdown. Do not relocate either side.
      if (
        start < oldPosition ||
        start > source.length ||
        oldRemaining > source.length - start ||
        (oldRemaining === 0 && newRemaining === 0)
      )
        return invalid("invalid or overlapping old hunk range");
      while (oldPosition < start) append("context", source[oldPosition++]!);
      if (newStart !== result.length) return invalid("new hunk coordinate disagrees with reconstructed target");
      while (oldRemaining > 0 || newRemaining > 0) {
        const line = patch[cursor++];
        if (line === undefined) return invalid("truncated hunk");
        const marker = line[0];
        if (marker !== " " && marker !== "+" && marker !== "-") return invalid("invalid hunk line");
        const noLF = patch[cursor] === "\\ No newline at end of file";
        if (noLF) cursor++;
        const text = line.slice(1) + (noLF ? "" : "\n");
        if (marker !== "+") {
          if (oldRemaining-- <= 0 || source[oldPosition++] !== text)
            return invalid("old hunk content or count disagrees with base");
        }
        if (marker !== "-" && newRemaining-- <= 0) return invalid("new hunk count exceeded");
        if (marker !== " ") changed = true;
        append(marker === " " ? "context" : marker === "-" ? "removed" : "added", text);
      }
    }
    if (!changed) return invalid("patch has no text change");
    while (oldPosition < source.length) append("context", source[oldPosition++]!);
    return { kind: "success", runs, postimage: encoder.encode(result.join("")) };
  } catch (error) {
    return { kind: "failure", reason: error instanceof Error ? error.message : String(error) };
  }
};
