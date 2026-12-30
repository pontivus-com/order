import { markdownLanguage } from "@codemirror/lang-markdown";

export const pinnedMarkdownBlocks = (text: string) => {
  const blocks: { from: number; to: number; type: string }[] = [];
  const tree = markdownLanguage.parser.parse(text);
  for (let node = tree.topNode.firstChild; node !== null; node = node.nextSibling)
    blocks.push({ from: node.from, to: node.to, type: node.type.name });
  return blocks;
};

export const markdownSections = (text: string) => {
  const headings = pinnedMarkdownBlocks(text).filter((b) => /^(ATX|Setext)Heading[12]$/.test(b.type));
  return headings.flatMap((b, i) => {
    if (!b.type.endsWith("2")) return [];
    const title = text
      .slice(b.from, b.to)
      .replace(/^ {0,3}##[ \t]+/, "")
      .replace(/\r?\n *-+ *$/, "")
      .replace(/[ \t]+#+[ \t]*$/, "")
      .trim();
    return [
      {
        title,
        from: b.from,
        to: headings[i + 1]?.from ?? text.length,
        body: text.slice(b.to, headings[i + 1]?.from ?? text.length),
      },
    ];
  });
};

export const clearFindingsText = "No current findings. You can continue the conversation.";

export const findingsSection = (text: string) => {
  const sections = markdownSections(text).filter((s) => s.title === "Findings");
  return sections.length === 1 && sections[0].body.trim() ? sections[0].body : null;
};
