import { describe, expect, it } from "vitest";
import { interpretMarkdownProposal } from "../src/core/markdown-proposal.ts";

const encode = (text: string) => new TextEncoder().encode(text);
const hash = "sha256:" + "0".repeat(64);
const header = "--- a/doc.md\n+++ b/doc.md\n";
describe("exact Markdown proposal interpretation", () => {
  it("preserves deleted and added text, BOM, CRLF and EOF without LF", () => {
    const base = "\ufeff# Heading\r\nold";
    const result = interpretMarkdownProposal("doc.md", hash, encode(base),
      header + "@@ -1,2 +1,2 @@\n \ufeff# Heading\r\n-old\n\\ No newline at end of file\n+new\r\n");
    expect(result).toEqual({ kind: "success", runs: [
      {kind: "context", text: "\ufeff# Heading\r\n"}, {kind: "removed", text: "old"},
      {kind: "added", text: "new\r\n"}], postimage: encode("\ufeff# Heading\r\nnew\r\n") });
  });
  it("rejects old offsets, new offsets, malformed counts, extra sections and deletion", () => {
    for (const patch of [
      header + "@@ -2 +2 @@\n-old\n+new\n",
      header + "@@ -1 +2 @@\n-old\n+new\n",
      header + "@@ -1,2 +1 @@\n-old\n+new\n",
      header + "@@ -1 +1 @@\n-old\n+new\n" + header,
      "--- a/doc.md\n+++ /dev/null\n@@ -1 +0,0 @@\n-old\n",
    ]) expect(interpretMarkdownProposal("doc.md", hash, encode("old\n"), patch).kind).toBe("failure");
  });
  it("distinguishes empty existing document from absent target", () => {
    const newPatch = "diff --git a/doc.md b/doc.md\nnew file mode 100644\n--- /dev/null\n+++ b/doc.md\n@@ -0,0 +1 @@\n+new\n";
    expect(interpretMarkdownProposal("doc.md", null, null, newPatch).kind).toBe("success");
    expect(interpretMarkdownProposal("doc.md", hash, encode(""), newPatch).kind).toBe("failure");
    expect(interpretMarkdownProposal("doc.md", hash, encode("old\n"),
      header + "@@ -1 +0,0 @@\n-old\n")).toEqual({
        kind: "success", runs: [{kind: "removed", text: "old\n"}], postimage: encode("") });
  });
  it("round trips both documents across separated hunks and complex Markdown without normalizing text", () => {
    const original = "# Title\n\n| A | B |\n|---|---|\n| old | 2 |\n\n```ts\nlet x = 1;\n```\n\n[ref]: /old\n";
    const expected = "# Title\n\n| A | B |\n|---|---|\n| new | 2 |\n\n```ts\nlet x = 1;\n```\n\n[ref]: /new\n";
    const result = interpretMarkdownProposal("doc.md", hash, encode(original),
      header + "@@ -5 +5 @@\n-| old | 2 |\n+| new | 2 |\n@@ -11 +11 @@\n-[ref]: /old\n+[ref]: /new\n");
    expect(result.kind).toBe("success");
    if (result.kind !== "success") throw new Error(result.reason);
    expect(encode(result.runs.filter(run => run.kind !== "added").map(run => run.text).join(""))).toEqual(encode(original));
    expect(encode(result.runs.filter(run => run.kind !== "removed").map(run => run.text).join(""))).toEqual(encode(expected));
    expect(result.postimage).toEqual(encode(expected));
  });
  it("handles zero-length ranges, empty creation and rejects invalid UTF-8, conflicting mode and unterminated context", () => {
    expect(interpretMarkdownProposal("doc.md", hash, encode("a\nb\n"),
      header + "@@ -1,0 +2 @@\n+x\n")).toMatchObject({ kind: "success", postimage: encode("a\nx\nb\n") });
    const empty = "diff --git a/doc.md b/doc.md\nnew file mode 100644\nindex 0000000..e69de29\n";
    expect(interpretMarkdownProposal("doc.md", null, null, empty)).toEqual({kind: "success", runs: [], postimage: encode("")});
    for (const patch of [
      empty.replace("e69de29", "abcdef0"),
      empty.replace("e69de29", "e69de29 100755"),
      header + "@@ -1 +1 @@\n-a\n+b\n\\ No newline at end of file\n@@ -2 +2 @@\n-b\n+c\n",
    ]) expect(interpretMarkdownProposal("doc.md", patch.startsWith("diff") ? null : hash,
      patch.startsWith("diff") ? null : encode("a\nb\n"), patch).kind).toBe("failure");
    expect(interpretMarkdownProposal("doc.md", hash, Uint8Array.from([0xc3, 0x28]), header + "@@ -1 +1 @@\n-a\n+b\n").kind).toBe("failure");
    expect(interpretMarkdownProposal("doc.md", hash, encode("a\n"), header + "@@ -1 +1 @@\n-a\n+\ud800\n").kind).toBe("failure");
  });
  it("matches quoted UTF-8 paths without accepting another target", () => {
    const patch = 'diff --git "a/caf\\303\\251.md" "b/caf\\303\\251.md"\n--- "a/caf\\303\\251.md"\n+++ "b/caf\\303\\251.md"\n@@ -1 +1 @@\n-old\n+new\n';
    expect(interpretMarkdownProposal("café.md", hash, encode("old\n"), patch).kind).toBe("success");
    expect(interpretMarkdownProposal("cafe.md", hash, encode("old\n"), patch).kind).toBe("failure");
  });
});
