import { expect, test } from "bun:test";
import { QueryClient } from "@tanstack/react-query";
import { RunEventSchema, RunIdSchema, type RunEvent } from "../src/core/contracts.ts";
import { mergeRunEvents, runEventHistoryIsContiguous, shareRunEventQueryData, workbenchQueryKeys } from "../ui/src/query-keys.ts";

const runId = RunIdSchema.parse("run_00000000-0000-4000-8000-000000000001");
const event = (sequence: number): RunEvent => RunEventSchema.parse({
  id: `event_00000000-0000-4000-8000-${String(sequence).padStart(12, "0")}`,
  runId, sequence, occurredAt: "2026-12-26T00:00:00.000Z",
  event: { tag: "AGENT_MESSAGE_FINAL", text: `Message ${sequence}`, evidence: [] },
});
const queryClient = () => {
  const client = new QueryClient();
  client.setQueryDefaults(workbenchQueryKeys.runEventsRoot, { structuralSharing: shareRunEventQueryData });
  return client;
};

test("RUN-EVENT-ORDER sparse successful data remains unproved until full-history convergence", async () => {
  const client = queryClient(), key = workbenchQueryKeys.runEvents(runId);
  let complete!: (value: readonly RunEvent[]) => void;
  const inFlight = new Promise<readonly RunEvent[]>((resolve) => { complete = resolve; });
  const fetch = client.fetchQuery({ queryKey: key, queryFn: () => inFlight });
  client.setQueryData(key, [event(7)]);
  expect(client.getQueryState(key)?.status).toBe("success");
  expect(runEventHistoryIsContiguous(client.getQueryData(key), runId)).toBe(false);
  complete([1, 2, 3, 4, 5, 6, 7].map(event));
  await fetch;
  expect(client.getQueryData(key)).toEqual([1, 2, 3, 4, 5, 6, 7].map(event));
  expect(runEventHistoryIsContiguous(client.getQueryData(key), runId)).toBe(true);
  client.clear();
});

test("RUN-EVENT-ORDER stale cache write cannot erase terminal events or admit conflicts", () => {
  const client = queryClient(), key = workbenchQueryKeys.runEvents(runId);
  client.setQueryData(key, [event(1), event(2)]);
  const stale = client.getQueryData<readonly RunEvent[]>(key)!;
  client.setQueryData<readonly RunEvent[]>(key, (current) => mergeRunEvents(current, [event(3)]));
  client.setQueryData(key, stale);
  expect(client.getQueryData(key)).toEqual([event(1), event(2), event(3)]);
  expect(() => client.setQueryData(key, [{ ...event(2), event: { tag: "AGENT_MESSAGE_FINAL", text: "Different", evidence: [] } }])).toThrow(/conflicting immutable/);
  expect(() => mergeRunEvents([event(1)], [{ ...event(2), runId: RunIdSchema.parse("run_00000000-0000-4000-8000-000000000002") }])).toThrow(/Run identity/);
  const other = ["otherQuery", "unrelated"] as const;
  client.setQueryData(other, [event(1)]); client.setQueryData(other, []);
  expect(client.getQueryData(other)).toEqual([]);
  client.clear();
});
