import { expect, test } from "bun:test";
import { submitStageDecision } from "../src/daemon/stage.ts";
import { loadRunEvents, loadRunsForWorkItem } from "../src/shell/sqlite.ts";
import { mockExternalOpenCodeApi } from "./external-opencode-api.ts";
import { fixture } from "./workflow-browser-journey.test.ts";

const receive = async (text: string) => {
  const { page, runtime, item, sdkTmp } = await fixture();
  await page.goto("about:blank");
  const restore = mockExternalOpenCodeApi(sdkTmp, () => "old-model", () => []);
  const api = globalThis.fetch, profiles: unknown[] = [];
  globalThis.fetch = Object.assign(async (input: RequestInfo | URL, init?: RequestInit) => {
    const req = new Request(input instanceof Request ? input.clone() : input, init);
    const res = await api(input, init);
    if (!req.url.endsWith("/context")) return res;
    profiles.push((await (await api(req.url.slice(0, -8))).json()).data.permissions);
    const body = await res.json();
    body.data[1].content[0].text = text;
    return Response.json(body);
  }, { preconnect: api.preconnect });
  try {
    await submitStageDecision(runtime, item.id, { expectedStage: "IDEA", expectedDecisionSequence: 0,
      expectedSourceRevisionId: item.sourceRevisionId, expectedApprovalId: null, expectedRunId: null,
      expectedRunEventSequence: 0, decision: { tag: "START_RESEARCH" } });
    const run = loadRunsForWorkItem(runtime.database, item.id)[0]!;
    await runtime.stageTurnTasks.get(run.id);
    const events = loadRunEvents(runtime.database, run.id).map(row => row.event);
    return { profiles, result: events.filter(e => e.tag === "AGENT_MESSAGE_FINAL" || e.tag === "PROVIDER_FAILED") };
  } finally { globalThis.fetch = api; restore(); }
};

test("OPENCODE-OUTPUT-FRAMING", async () => {
  const trailer = "</arg_value:a123bc45></tool_call:a123bc45></tool_calls:a123bc45>";
  const message = { tag: "AGENT_MESSAGE_FINAL", text: 'Keep "]"\r\n' + trailer, evidence: [] } as const;
  const array = JSON.stringify([message]);
  const accepted = await receive(array + trailer);
  expect(accepted.result).toEqual([message]);
  expect(accepted.profiles).toHaveLength(1);
  const forbidden = { tag: "PROVIDER_FAILED", detail: "forged", evidence: [] };
  const refused = await receive(JSON.stringify([message, forbidden]) + trailer);
  expect(refused.result).toMatchObject([{ tag: "PROVIDER_FAILED", detail: expect.stringContaining("not admitted") }]);
  expect(refused.profiles).toHaveLength(1);
  for (const invalid of [array + trailer.replace("a123bc45", "01234567"), array + "[]" + trailer, array + trailer + trailer,
    array + trailer + "more", JSON.stringify([message, {tag:"UNKNOWN"}]) + trailer]) {
    const rejected = await receive(invalid);
    expect(rejected.result).toMatchObject([{ tag: "PROVIDER_FAILED" }]);
    expect(rejected.profiles[1]).toEqual([{ action: "*", resource: "*", effect: "deny" }]);
  }
}, 40000);
