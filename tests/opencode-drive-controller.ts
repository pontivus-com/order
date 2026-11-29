import { appendFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const driveRoot = process.env.PONTIVUS_ORDER_OPENCODE_DRIVE_ROOT;
const marker = process.env.ORDER_SD20_COMPATIBLE;
const endpoint = process.env.ORDER_SD20_BACKEND_ENDPOINT;
const prompt = process.env.ORDER_SD20_EXPECTED_PROMPT;
const transcript = process.env.ORDER_SD20_TRANSCRIPT;
if (!driveRoot || !marker || !endpoint || !prompt || !transcript) {
  throw new TypeError("SD20 Drive controller environment is incomplete");
}

const moduleUrl = (path: string): string =>
  pathToFileURL(join(driveRoot, path)).href;

const drive = await import(
  moduleUrl("node_modules/opencode-drive/src/index.ts")
);
const { Effect, Llm } = drive;
const SimulationConnector = await import(
  moduleUrl("node_modules/opencode-drive/src/simulation/connector.ts")
);
const LlmController = await import(
  moduleUrl("node_modules/opencode-drive/src/driver/llm-controller.ts")
);

// This isolated feasibility case admits exactly one normal model exchange.
// The title handler is independent; later productive scenarios must supply
// their own ordered steps and assert actual native tool results.
let observed = 0;
let attached = false;
const deadline = Date.now() + 30_000;
const record = (value: unknown): void => appendFileSync(transcript, JSON.stringify(value) + "\n");
const response = (request: {id: string; url: string; body: unknown}, index: number) => {
  const body = JSON.stringify(request.body);
  if (index !== 0 || observed !== 0 || !body.includes(prompt) || !body.includes("order-sim-model")) {
    record({ kind: "unexpected", id: request.id, index });
    throw new Error("Unexpected model exchange in exact-pin scenario");
  }
  observed++;
  record({ kind: "normal", id: request.id, index, model: "order-sim-model" });
  return LlmController.response(
    Llm.text('[{"tag":"AGENT_MESSAGE_FINAL","text":"drive-production-admission","evidence":[]}]'),
    Llm.finish("stop"),
  );
};

const program = Effect.scoped(
  Effect.gen(function* () {
    while (!attached && Date.now() < deadline) {
      const cycle = Effect.scoped(
        Effect.gen(function* () {
          const controller = yield* LlmController.make({
            requestTimeout: 60_000,
            settlementTimeout: 60_000,
          });
          yield* controller.title(() => Effect.succeed("Order certification"));
          yield* controller.serve(response);
          const backend = yield* SimulationConnector.backend(endpoint, {
            connectTimeout: 1_000,
            requestTimeout: 60_000,
            compatibility: "required",
          });
          yield* backend.attachTools([]);
          const attachment = yield* controller.attach(backend);
          attached = true;
          yield* Effect.promise(() => Bun.write(marker, "attached\n"));
          yield* backend.closed.pipe(Effect.ensuring(attachment.detach()));
        }),
      );
      yield* Effect.matchCauseEffect(cycle, {
        onFailure: (cause: unknown) => attached
          ? Effect.die(cause)
          : Effect.sleep("100 millis"),
        onSuccess: () => Effect.void,
      });
    }
    if (!attached) return yield* Effect.die(new Error("Drive did not attach before deadline"));
    if (observed !== 1) return yield* Effect.die(new Error("Expected exactly one observed normal exchange"));
  }),
);
await Effect.runPromise(program);
