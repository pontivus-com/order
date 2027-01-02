import { expect, test } from "bun:test";
import type { Locator } from "@playwright/test";
import { fixture } from "./workflow-browser-journey.test.ts";

const messageEdges = (article: Locator, end: boolean) => article.evaluate((node, right) => {
  const edge = (text: Text) => {
    const range = document.createRange();
    range.selectNodeContents(text);
    return range.getBoundingClientRect()[right ? "right" : "left"];
  };
  const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
  const edges = [];
  for (let text = walker.nextNode(); text; text = walker.nextNode()) {
    if (text.textContent?.trim()) edges.push(edge(text as Text));
  }
  if (edges.length < 3) throw new Error("Missing sender, content or timestamp");
  return Math.max(...edges) - Math.min(...edges);
}, end);

test("Dialogue aligns both senders and keeps the last turn above Send", async () => {
  const { page, installReply } = await fixture();
  const question = "Which environment should we use?";
  const answer = "Use staging.";
  installReply(turn => turn === 1
    ? [{ tag: "HUMAN_INPUT_REQUESTED", category: "INFORMATION", question }]
    : [{ tag: "AGENT_MESSAGE_FINAL", text: "Staging is selected. ".repeat(240), evidence: [] }]);
  await page.getByRole("button", { name: "Start Research" }).click();
  const input = page.getByRole("textbox", { name: "Message input" });
  const send = page.getByRole("button", { name: "Send", exact: true });
  const messages = page.getByTestId("workbench-dialogue-transcript").getByRole("article");
  await page.getByText(question, { exact: true }).waitFor();
  await input.fill(answer);
  await send.click();
  await page.getByText(/^Staging is selected/).first().waitFor();
  await page.getByPlaceholder("Send a message").waitFor();
  expect(await messageEdges(messages.filter({ hasText: answer }).first(), true)).toBeLessThanOrEqual(1);
  expect(await messageEdges(messages.filter({ hasText: question }).first(), false)).toBeLessThanOrEqual(1);
  const last = messages.filter({ hasText: "Staging is selected" }).last();
  await page.getByTestId("workbench-dialogue-transcript").evaluate(node => { node.scrollTop = node.scrollHeight; });
  const box = (await last.boundingBox())!, dock = (await page.getByTestId("workbench-dialogue-footer").boundingBox())!;
  expect(box.y + box.height).toBeLessThanOrEqual(dock.y + 1);
  expect(await send.isVisible()).toBe(true);
}, 30000);
