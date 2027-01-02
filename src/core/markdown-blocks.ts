import { markdownLanguage } from "@codemirror/lang-markdown";

export const pinnedMarkdownBlocks = (text: string) => {
  const blocks: { from: number; to: number; type: string }[] = [];
  const tree = markdownLanguage.parser.parse(text);
  for (let node = tree.topNode.firstChild; node !== null; node = node.nextSibling)
    blocks.push({ from: node.from, to: node.to, type: node.type.name });
  return blocks;
};
